"""Export the approved 今天吃什么 catalogue, without raw recipes or user data."""
import hashlib
import gzip
import json
from pathlib import Path
import sys

source = Path(sys.argv[1]).resolve()
root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(source))
from fooddb.recommender import Catalog, QUESTIONS, LEGACY_QUESTIONS, COMMON
from fooddb.configuration import DIMENSIONS
from fooddb.preferences import PREFERENCE_DIMENSIONS
from fooddb.decision import DECISION_DB

catalog = Catalog()
columns = ["id", "foodId", "name", "variant", "searchName", "category", "cluster", "attributes", "tags", "badges", "description", "mealIdea", "findAt", "explanation", "common", "rank", "homeRank"]
profiles = []
for row in catalog.rows.values():
    summary = catalog.summary(row)
    bonus = (.2 if any(s["source_id"] in {"everyday_food", "howtocook"} for s in row["sources"]) else 0) + (.35 if row.get("observed_on_menu") else 0)
    def rank(seed):
        return int(hashlib.sha256((seed + row["id"]).encode()).hexdigest()[:12], 16) / 16**12 + bonus
    profiles.append([
        row["id"], row["food_type_id"], row["food_name"], summary["variant_name"], summary["search_name"], row["category"], row["cluster_id"],
        {k:v["value"] for k,v in row["attributes"].items() if v["state"] == "known" and v["value"] is not None},
        {k:sorted(v) for k,v in row["tags"].items() if v}, summary["badges"], summary["description"], summary["meal_idea"], summary["find_at"], summary["explanation"],
        row["food_name"] in COMMON or row["version_name"] in COMMON, rank("first"), rank("for-you-v1"),
    ])
data = {
    "schemaVersion":1, "sourceBuiltAt":catalog.metadata["built_at"],
    "sourceSha256":hashlib.sha256(DECISION_DB.read_bytes()).hexdigest(),
    "foodCount":len({r["food_type_id"] for r in catalog.rows.values()}), "profileCount":len(profiles),
    "columns":columns, "profiles":profiles,
    "questions":{key:value for key,value in QUESTIONS.items() if key not in LEGACY_QUESTIONS},
    "attributeDimensions":list(DIMENSIONS) + list(PREFERENCE_DIMENSIONS),
}
target = root / "public/assets/outside-foods.json"
encoded=(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
target.write_bytes(encoded)
target.with_suffix(".bin").write_bytes(gzip.compress(encoded,compresslevel=9,mtime=0))

# Golden fixtures come from the original Python algorithm, not the port.
fixtures = []
def record(answers, finish=False, history=None):
    payload = {"answers":json.loads(json.dumps(answers)), "finish":finish, "seed":"first", **(history or {})}
    result = catalog.for_you(payload) if history is not None else catalog.explore(payload)
    filtered = catalog.filtered(answers)[0]
    fixtures.append({"payload":payload, "home":history is not None,
        "expected":{"phase":result["phase"], "count":result["candidate_count"],
            "question":result.get("question"),
            "filteredHash":hashlib.sha256("\n".join(sorted(r["id"] for r in filtered)).encode()).hexdigest(),
            "firstIds":[r["configuration_id"] for r in result.get("recommendations",[])[:32]],
            "possibleCount":result.get("possible_count")}})
record([])
for direction in range(12):
    answers=[]
    for step in range(6):
        state=catalog.explore({"answers":answers})
        if state["phase"] != "question": break
        q=state["question"]
        choices=[] if direction == 11 else [q["options"][(direction + step) % len(q["options"])]["id"]]
        if direction % 4 == 0 and len(q["options"])>1:
            choices=list(dict.fromkeys(choices+[q["options"][(direction + step + 1) % len(q["options"])]["id"]]))
        answers.append({"question_id":q["id"],"option_ids":choices})
        record(answers)
    record(answers, True)
for name in ("牛肉面", "奶茶", "麻婆豆腐"):
    ids=[r["id"] for r in catalog.rows.values() if r["food_name"]==name][:1]
    if ids:
        record([], True, {"favorites":ids+ids,"chosen":ids,"known":[]})
record([], True, {"favorites":[],"chosen":[],"known":[]})
fixture_path=root / "tests/fixtures/outside-food-parity.json"
fixture_path.parent.mkdir(parents=True,exist_ok=True)
fixture_path.write_text(json.dumps(fixtures,ensure_ascii=False,separators=(",", ":"))+"\n")
print(json.dumps({"foods":data["foodCount"],"profiles":len(profiles),"bytes":target.stat().st_size,"parityCases":len(fixtures)}))
