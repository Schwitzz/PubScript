import type { Db } from "./db.js";
import type { User } from "@pubscript/core";

declare module "fastify" {
  interface FastifyInstance {
    db: Db;
  }
  interface FastifyRequest {
    user: User | null;
  }
}
