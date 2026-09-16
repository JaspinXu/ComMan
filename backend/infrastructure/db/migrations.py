from .schema import SCHEMA


def migrate(db) -> bool:
    # Execute statements individually: executescript commits implicitly.
    for statement in SCHEMA.split(";"):
        if statement.strip():
            db.execute(statement)
    version = db.execute("PRAGMA user_version").fetchone()[0]
    columns = {row["name"] for row in db.execute("PRAGMA table_info(runs)")}
    if version < 1:
        if "story_background" not in columns:
            db.execute("ALTER TABLE runs ADD COLUMN story_background TEXT NOT NULL DEFAULT ''")
        db.execute("PRAGMA user_version=1")
    return "scene_id" in columns
