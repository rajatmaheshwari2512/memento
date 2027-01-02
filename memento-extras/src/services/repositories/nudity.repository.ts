import { database } from "../../db/database.ts";

export function recordNuditySwitch(on: boolean): void {
  if (on) {
    database().prepare("INSERT INTO nudity_switch (id, on_since) VALUES (1, ?) ON CONFLICT (id) DO NOTHING").run(new Date().toISOString());
  } else {
    database().prepare("DELETE FROM nudity_switch").run();
  }
}

export function nudityOnSince(): string | null {
  const row = database().prepare("SELECT on_since FROM nudity_switch WHERE id = 1").get() as { on_since: string } | undefined;
  return row?.on_since ?? null;
}
