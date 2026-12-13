// Archived migrations contain fixed DDL only. Keep them executable for clean
// database rehearsals without bringing the old ORM into the application.
export type MigrateUpArgs = { db: { execute: (statement: string) => Promise<unknown> } };
export type MigrateDownArgs = MigrateUpArgs;
export function sql(statement: TemplateStringsArray): string {
  if (statement.length !== 1) throw new Error("Only static migration SQL is supported.");
  return statement[0];
}
