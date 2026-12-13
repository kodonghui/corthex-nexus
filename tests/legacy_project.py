"""Build legacy snapshot fixtures from the project migration's preserved stage entries."""

import json


def legacy_layout(record):
    """Use the original stage keys and split the two wireframe scopes for legacy tests."""
    stages = {}
    for stage in record["stages"].values():
        origin = stage.get("legacy")
        if isinstance(origin, dict):
            stages.update(origin)
        elif isinstance(origin, str):
            entry = {key: value for key, value in stage.items() if key != "legacy"}
            if "checkpoints" in entry:
                entry["checkpoints"] = [
                    {key: value for key, value in checkpoint.items() if key != "legacy"}
                    for checkpoint in entry["checkpoints"]
                ]
            stages[origin] = entry
    return {**record, "stages": dict(sorted(stages.items()))}


def legacy_project_settings(root):
    path = root / ".corthex" / "project.json"
    return legacy_layout(json.loads(path.read_text(encoding="utf-8")))
