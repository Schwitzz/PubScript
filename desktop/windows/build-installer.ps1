<#
.SYNOPSIS
  Builds the standalone PubScript Windows Desktop application and Inno Setup installer.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File desktop/windows/build-installer.ps1
#>
[CmdletBinding()]
param(
  [string]$Version = "",
  [switch]$SkipWebBuild
)

$ErrorActionPreference = "Stop"

# Refresh PATH in case tools were recently installed via winget
$env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
            [System.Environment]::GetEnvironmentVariable("Path", "User")

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $RootDir

if (-not $Version) {
  if ($env:PUBSCRIPT_VERSION) {
    $Version = $env:PUBSCRIPT_VERSION
  } else {
    $pkg = Get-Content (Join-Path $RootDir "package.json") -Raw | ConvertFrom-Json
    $Version = $pkg.version
  }
}

$StageDir = Join-Path $RootDir "dist\win-stage"
$OutDir   = Join-Path $RootDir "dist"

Write-Host "==> Building PubScript Windows Installer v$Version" -ForegroundColor Cyan

# Ensure pnpm is available
$pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
if (-not $pnpmCmd) {
  Write-Host "    Enabling pnpm via corepack..."
  corepack enable
  corepack prepare pnpm@9.15.9 --activate
}

if (-not $SkipWebBuild) {
  Write-Host "==> [1/6] Building production web bundle (apps/web/dist)..." -ForegroundColor Cyan
  pnpm --filter @pubscript/web run build
  if ($LASTEXITCODE -ne 0) { throw "Web build failed" }
}

Write-Host "==> [2/6] Preparing staging tree at $StageDir..." -ForegroundColor Cyan
if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
New-Item -ItemType Directory -Force -Path `
  (Join-Path $StageDir "apps\web"), `
  (Join-Path $StageDir "server\dist"), `
  (Join-Path $StageDir "runtime") | Out-Null

$runtimePkg = @{
  name    = "pubscript-desktop-runtime"
  version = $Version
  private = $true
  type    = "module"
} | ConvertTo-Json
[System.IO.File]::WriteAllText((Join-Path $StageDir "package.json"), $runtimePkg)

Write-Host "==> [3/6] Bundling server (esbuild) & Windows native modules (better-sqlite3, argon2)..." -ForegroundColor Cyan
$esbuildExe = Get-ChildItem -Path (Join-Path $RootDir "node_modules\.pnpm") -Filter "esbuild.exe" -Recurse -ErrorAction SilentlyContinue |
  Select-Object -First 1 -ExpandProperty FullName
if (-not $esbuildExe) {
  $esbuildExe = Get-Command esbuild -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
}
if (-not $esbuildExe) { throw "Could not find esbuild.exe under node_modules/.pnpm. Run pnpm install first." }

$serverOut = Join-Path $StageDir "server\dist\server.mjs"
$banner = "import { createRequire as __psCreateRequire } from 'node:module'; const require = __psCreateRequire(import.meta.url);"
& $esbuildExe "server/src/index.ts" `
  --bundle `
  --platform=node `
  --target=node22 `
  --format=esm `
  "--banner:js=$banner" `
  "--outfile=$serverOut" `
  --external:better-sqlite3 `
  --external:argon2
if ($LASTEXITCODE -ne 0) { throw "esbuild server bundle failed" }

# Copy better-sqlite3, argon2, and their transitive runtime dependencies
$copyScript = @'
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import { createRequire } from "node:module";

const [serverDir, outModules] = process.argv.slice(2);
mkdirSync(outModules, { recursive: true });
const seen = new Set();

function copyPkg(pkgName, fromDir) {
  if (seen.has(pkgName)) return;
  seen.add(pkgName);
  const req = createRequire(join(fromDir, "package.json"));
  let pkgJsonPath;
  try {
    pkgJsonPath = req.resolve(`${pkgName}/package.json`);
  } catch {
    const entry = req.resolve(pkgName);
    let cur = dirname(realpathSync(entry));
    while (cur !== parse(cur).root && !existsSync(join(cur, "package.json"))) {
      cur = dirname(cur);
    }
    pkgJsonPath = join(cur, "package.json");
  }
  const realPkgDir = dirname(realpathSync(pkgJsonPath));
  const destDir = join(outModules, pkgName);
  mkdirSync(dirname(destDir), { recursive: true });
  cpSync(realPkgDir, destDir, { recursive: true, dereference: true });
  const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
  const deps = Object.keys(pkgJson.dependencies ?? {});
  for (const dep of deps) {
    copyPkg(dep, realPkgDir);
  }
}

copyPkg("better-sqlite3", serverDir);
copyPkg("argon2", serverDir);
'@

$tmpNodeScript = Join-Path $env:TEMP "pubscript-copy-native.mjs"
[System.IO.File]::WriteAllText($tmpNodeScript, $copyScript)
try {
  node $tmpNodeScript (Join-Path $RootDir "server") (Join-Path $StageDir "node_modules")
  if ($LASTEXITCODE -ne 0) { throw "Copying native node_modules failed" }
} finally {
  Remove-Item -Force $tmpNodeScript -ErrorAction SilentlyContinue
}

Copy-Item -Recurse -Force (Join-Path $RootDir "server\src\migrations") (Join-Path $StageDir "server\dist\migrations")
Copy-Item -Recurse -Force (Join-Path $RootDir "apps\web\dist") (Join-Path $StageDir "apps\web\dist")

Write-Host "==> [4/6] Bundling portable Node.js runtime (runtime/node.exe)..." -ForegroundColor Cyan
# Download Node 22 LTS to match the version used for pnpm install and native module compilation
$nodeVersion = "v22.21.1"
$nodeZip = Join-Path $env:TEMP "node-$nodeVersion-win-x64.zip"
$nodeUrl = "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip"
Write-Host "    Downloading Node.js $nodeVersion..."
Invoke-WebRequest -Uri $nodeUrl -OutFile $nodeZip -UseBasicParsing
$nodeExtractDir = Join-Path $env:TEMP "node-$nodeVersion-extract"
if (Test-Path $nodeExtractDir) { Remove-Item -Recurse -Force $nodeExtractDir }
Expand-Archive -Path $nodeZip -DestinationPath $nodeExtractDir -Force
$nodeExe = Join-Path $nodeExtractDir "node-$nodeVersion-win-x64\node.exe"
if (-not (Test-Path $nodeExe)) { throw "Node.js executable not found after extraction" }
Copy-Item -Force $nodeExe (Join-Path $StageDir "runtime\node.exe")
Remove-Item -Force $nodeZip -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force $nodeExtractDir -ErrorAction SilentlyContinue

Write-Host "==> [5/6] Publishing native Windows WebView2 desktop shell (PubScript.exe)..." -ForegroundColor Cyan
$csproj = Join-Path $PSScriptRoot "PubScript.Desktop\PubScript.Desktop.csproj"
$publishDir = Join-Path $RootDir "dist\win-shell-publish"
if (Test-Path $publishDir) { Remove-Item -Recurse -Force $publishDir }

dotnet publish $csproj -c Release -r win-x64 --self-contained true -p:Version=$Version -o $publishDir
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }

Copy-Item -Recurse -Force (Join-Path $publishDir "*") $StageDir

Write-Host "==> [6/6] Compiling Inno Setup installer..." -ForegroundColor Cyan
$isccCandidates = @(
  "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
  "C:\Program Files\Inno Setup 6\ISCC.exe",
  (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
  throw "Inno Setup 6 (ISCC.exe) not found. Install via: winget install JRSoftware.InnoSetup"
}

$issFile = Join-Path $PSScriptRoot "pubscript.iss"
& $iscc "/DMyAppVersion=$Version" "/DStageDir=$StageDir" "/DOutputDir=$OutDir" $issFile
if ($LASTEXITCODE -ne 0) { throw "Inno Setup compilation failed" }

$installerPath = Join-Path $OutDir "PubScript-Setup-$Version-x64.exe"
if (-not (Test-Path $installerPath)) { throw "Expected installer not found at $installerPath" }
$sizeMB = [math]::Round((Get-Item $installerPath).Length / 1MB, 1)
Write-Host ""
Write-Host "Built Windows installer: $installerPath ($sizeMB MB)" -ForegroundColor Green
