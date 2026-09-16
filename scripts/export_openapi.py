"""Export the offline API contract: python -m scripts.export_openapi."""
from __future__ import annotations

import argparse
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

from backend.core.config import Settings

SNAPSHOT = Path(__file__).resolve().parents[1] / "shared/openapi.snapshot.json"


def offline_app(root: Path):
    """Build an isolated app without reading local credentials or using live services."""
    settings = Settings(
        database_path=root / "contract.db",
        soclaas_base_url="https://provider.invalid/v1", soclaas_api_key=None,
        soclaas_model="contract-model", request_timeout_seconds=1,
        imagegen_base_url="https://images.invalid/v1", imagegen_api_key=None,
        imagegen_model="", agent_image_path=root / "images",
    )
    # main also constructs its module-level ASGI app on first import.
    with patch.object(Settings, "from_env", return_value=settings):
        from backend.main import create_app
        from backend.runtime import build_runtime

        return create_app(build_runtime(settings))


def json_bytes(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + "\n").encode("utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=SNAPSHOT)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory:
        content = json_bytes(offline_app(Path(directory)).openapi())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(content)
    print(f"Wrote {args.output}")


if __name__ == "__main__":
    main()
