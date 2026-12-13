import { MaiData } from "../../src/data-object.ts";
import worker from "../../src/worker.ts";

export class InspectableMaiData extends MaiData {
  schema(): readonly Record<string, SqlStorageValue>[] {
    return this.ctx.storage.sql
      .exec(
        "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%' ORDER BY type, name"
      )
      .toArray();
  }

  expireCredential(id: string): void {
    this.ctx.storage.sql.exec(
      "UPDATE mai_server_credentials SET expires_at = 1 WHERE id = ?",
      id
    );
  }
}

export default worker;
