#ifndef MyAppVersion
  #define MyAppVersion "0.3.5"
#endif
#ifndef StageDir
  #define StageDir "..\..\dist\win-stage"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\dist"
#endif

[Setup]
AppId={{7A9B4C21-9C4D-4F32-B6E8-5D7F42B91A04}
AppName=PubScript
AppVersion={#MyAppVersion}
AppVerName=PubScript {#MyAppVersion}
AppPublisher=Schwitzz
AppPublisherURL=https://github.com/Schwitzz/PubScript
AppSupportURL=https://github.com/Schwitzz/PubScript/issues
AppUpdatesURL=https://github.com/Schwitzz/PubScript/releases
DefaultDirName={autopf}\PubScript
DefaultGroupName=PubScript
DisableProgramGroupPage=yes
LicenseFile=..\..\LICENSE
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#OutputDir}
OutputBaseFilename=PubScript-Setup-{#MyAppVersion}-x64
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\PubScript.exe
SetupIconFile=pubscript.ico
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\PubScript"; Filename: "{app}\PubScript.exe"; Comment: "Local-first novel & manuscript writing studio"
Name: "{autodesktop}\PubScript"; Filename: "{app}\PubScript.exe"; Tasks: desktopicon; Comment: "Local-first novel & manuscript writing studio"

[Run]
Filename: "{app}\PubScript.exe"; Description: "{cm:LaunchProgram,PubScript}"; Flags: nowait postinstall skipifsilent
