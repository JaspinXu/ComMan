"""Conversation-quality eval against a live OpenAI-compatible provider.

Runs the real orchestrator and direct-chat path on fixed scenarios, records
deterministic checks, and optionally asks Claude to grade the transcripts.

    python -m evals.conversation_eval run --label baseline          # needs SOCLAAS_API_KEY
    python -m evals.conversation_eval judge evals/results/baseline.json   # needs ANTHROPIC_API_KEY
    python -m evals.conversation_eval compare evals/results/a.json evals/results/b.json

Results are written to evals/results/ (Git-ignored).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import random
import re
import statistics
import tempfile
import time
from dataclasses import replace
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent
RESULTS = ROOT / "results"
JUDGE_MODEL = "claude-opus-5-5"
SENTENCE_END = tuple("。！？.!?」”）)…~～")
MARKDOWN = re.compile(r"(^|\n)\s*(#{1,6}\s|[-*•]\s|\d+[.、]\s)|\*\*|__")


def message_checks(content: str, name: str, earlier: list[str]) -> dict[str, Any]:
    stripped = content.strip()
    return {
        "chars": len(re.sub(r"\s", "", stripped)),
        "unfinished": not stripped.endswith(SENTENCE_END),
        "name_prefix": bool(re.match(rf"^[*【\[]*\s*{re.escape(name)}\s*[*】\]]*\s*[：:]", stripped)),
        "markdown": bool(MARKDOWN.search(stripped)),
        "think_leak": "<think" in stripped.lower(),
        "mentions_earlier": any(item in stripped for item in earlier) if earlier else None,
    }


# --------------------------------------------------------------------------- run


async def run(args: argparse.Namespace) -> Path:
    import httpx

    from backend.application.run_service import Orchestrator
    from backend.core.config import Settings, load_local_env
    from backend.domain.chat import ChatMessage
    from backend.domain.run import RunRequest
    from backend.infrastructure.db import SqliteRepository
    from backend.infrastructure.llm.factory import build_provider
    from backend.infrastructure.tools.registry import ToolRegistry

    load_local_env()
    scenarios = json.loads((ROOT / "scenarios.json").read_text(encoding="utf-8"))
    tmp = Path(tempfile.mkdtemp(prefix="comman-eval-"))
    settings = replace(Settings.from_env(), database_path=tmp / "eval.db")
    if not settings.soclaas_api_key:
        raise SystemExit("SOCLAAS_API_KEY is required for a live eval")
    repository = SqliteRepository(settings.database_path)
    repository.initialize()
    model = args.model or settings.soclaas_model
    semaphore = asyncio.Semaphore(args.concurrency)

    def provider_with_recorder() -> tuple[Any, list[dict[str, Any]], httpx.AsyncClient]:
        records: list[dict[str, Any]] = []

        async def record(response: httpx.Response) -> None:
            if not response.url.path.endswith("/chat/completions"):
                return
            entry: dict[str, Any] = {"status": response.status_code}
            if "json" in response.headers.get("content-type", ""):
                await response.aread()
                try:
                    data = response.json()
                    entry["finish_reason"] = data["choices"][0].get("finish_reason")
                    entry["usage"] = data.get("usage")
                except (ValueError, KeyError, IndexError, TypeError):
                    pass
            records.append(entry)

        client = httpx.AsyncClient(timeout=settings.request_timeout_seconds, event_hooks={"response": [record]})
        provider = build_provider(settings, ToolRegistry())
        provider.client = client
        return provider, records, client

    agents = {agent.id: agent for agent in repository.list_agents()}
    order = [agent_id for agent_id in ("linxi", "chengye", "shenzhi") if agent_id in agents]

    async def group(scenario: dict[str, Any]) -> dict[str, Any]:
        async with semaphore:
            provider, records, client = provider_with_recorder()
            orchestrator = Orchestrator(repository, provider)
            request = RunRequest(
                background=scenario["background"], prompt=scenario["prompt"], agent_ids=order, model=model
            )
            messages: list[dict[str, Any]] = []
            tools_used: list[str] = []
            error = None
            started = turn_start = time.perf_counter()
            first_text: float | None = None
            try:
                async for event in orchestrator.run(request):
                    now = time.perf_counter()
                    if event.type == "delta" and first_text is None:
                        first_text = now
                    elif event.type == "tool":
                        tools_used.append(event.content)
                    elif event.type == "message":
                        earlier = [item["name"] for item in messages]
                        messages.append(
                            {
                                "agent_id": event.agent_id,
                                "name": event.agent_name,
                                "content": event.content,
                                "seconds": round(now - turn_start, 2),
                                "first_text_seconds": round((first_text or now) - turn_start, 2),
                                "tools": tools_used,
                                "checks": message_checks(event.content, event.agent_name or "", earlier),
                            }
                        )
                        turn_start, first_text, tools_used = now, None, []
                    elif event.type == "error":
                        error = event.content
            finally:
                await client.aclose()
            for message, record in zip(messages, [r for r in records if r.get("status") == 200]):
                message["finish_reason"] = record.get("finish_reason")
                message["usage"] = record.get("usage")
            print(f"  group {scenario['id']}: {len(messages)} replies, {time.perf_counter() - started:.1f}s"
                  + (f", error: {error}" if error else ""))
            return {**scenario, "messages": messages, "error": error,
                    "seconds": round(time.perf_counter() - started, 2)}

    async def direct(scenario: dict[str, Any]) -> dict[str, Any]:
        async with semaphore:
            provider, records, client = provider_with_recorder()
            agent = agents[scenario["agent_id"]]
            history: list[ChatMessage] = []
            turns: list[dict[str, Any]] = []
            error = None
            try:
                for text in scenario["turns"]:
                    started = time.perf_counter()
                    try:
                        reply = await provider.direct_chat(agent, text, history, model=model)
                    except Exception as exc:  # recorded, not fatal for the whole eval
                        error = f"{type(exc).__name__}: {exc}"
                        break
                    turns.append({"user": text, "reply": reply, "seconds": round(time.perf_counter() - started, 2),
                                  "checks": message_checks(reply, agent.name, [])})
                    history += [ChatMessage(role="user", content=text), ChatMessage(role="assistant", content=reply)]
            finally:
                await client.aclose()
            for turn, record in zip(turns, [r for r in records if r.get("status") == 200]):
                turn["finish_reason"] = record.get("finish_reason")
            print(f"  direct {scenario['id']}: {len(turns)} turns" + (f", error: {error}" if error else ""))
            return {**scenario, "turns": turns, "error": error}

    print(f"Running {len(scenarios['group'])} group + {len(scenarios['direct'])} direct scenarios on {model}")
    results = await asyncio.gather(
        *(group(item) for item in scenarios["group"]), *(direct(item) for item in scenarios["direct"])
    )
    repository.close()
    personas = {agent_id: agents[agent_id].model_dump(by_alias=True, exclude={"portrait_url", "portrait_prompt"})
                for agent_id in order}
    output = {
        "label": args.label,
        "model": model,
        "personas": personas,
        "group": results[: len(scenarios["group"])],
        "direct": results[len(scenarios["group"]):],
    }
    RESULTS.mkdir(exist_ok=True)
    path = RESULTS / f"{args.label}.json"
    path.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    summarize(output)
    print(f"Saved {path}")
    return path


def summarize(data: dict[str, Any]) -> None:
    replies = [m for s in data["group"] for m in s["messages"]] + [t for s in data["direct"] for t in s["turns"]]
    group_replies = [m for s in data["group"] for m in s["messages"]]
    if not replies:
        print("No replies recorded")
        return

    def rate(key: str, items: list[dict[str, Any]]) -> str:
        values = [item["checks"][key] for item in items if item["checks"][key] is not None]
        return f"{sum(values)}/{len(values)}" if values else "-"

    chars = [item["checks"]["chars"] for item in group_replies] or [0]
    seconds = [item["seconds"] for item in replies]
    errors = sum(1 for s in data["group"] + data["direct"] if s.get("error"))
    firsts = [m["first_text_seconds"] for m in group_replies if "first_text_seconds" in m]
    print(
        f"[{data['label']}] replies={len(replies)} errors={errors}\n"
        f"  group chars median={statistics.median(chars):.0f} min={min(chars)} max={max(chars)}"
        f"  in 80-220: {sum(80 <= c <= 220 for c in chars)}/{len(chars)}\n"
        f"  finish=length: {sum(1 for r in replies if r.get('finish_reason') == 'length')}/{len(replies)}"
        f"  unfinished: {rate('unfinished', replies)}  name_prefix: {rate('name_prefix', replies)}"
        f"  markdown: {rate('markdown', replies)}  think_leak: {rate('think_leak', replies)}\n"
        f"  later group replies naming an earlier speaker: {rate('mentions_earlier', group_replies)}\n"
        f"  seconds per reply median={statistics.median(seconds):.1f} max={max(seconds):.1f}"
        + (f"  first text median={statistics.median(firsts):.1f}s" if firsts else "")
        + f"\n  tool calls: {sum(len(m.get('tools', [])) for m in group_replies)}"
    )


# ------------------------------------------------------------------------- judge


class Dimension(BaseModel):
    reason: str
    score: int


class GroupVerdict(BaseModel):
    persona_fidelity: Dimension
    interaction: Dimension
    distinctiveness: Dimension
    substance: Dimension
    format_fit: Dimension


class DirectVerdict(BaseModel):
    persona_fidelity: Dimension
    responsiveness: Dimension
    substance: Dimension
    format_fit: Dimension


class PairVerdict(BaseModel):
    reason: str
    winner: Literal["A", "B", "tie"]


GROUP_RUBRIC = """You grade a multi-agent group conversation from ComMan, a studio where users configure
character agents and ask them a shared question. Agents answer once each, in order; later agents see earlier replies.
Replies are shown as plain-text chat bubbles (Markdown is NOT rendered). Score each dimension 1-5 (5 = excellent),
writing a one-sentence reason first:
- persona_fidelity: each speaker sounds like their configured role, worldview, traits and personality dimensions.
- interaction: later speakers genuinely engage earlier ones (build on, question, disagree) instead of parallel monologues.
- distinctiveness: speakers contribute different angles; little repetition across replies.
- substance: concrete, specific to the background and question, useful to the user.
- format_fit: fits a chat bubble: conversational length suited to the question, complete sentences, no Markdown
  syntax, no name prefixes, not truncated."""

DIRECT_RUBRIC = """You grade a one-to-one chat between a user and a configured character agent in ComMan.
Replies are shown as plain-text chat bubbles (Markdown is NOT rendered). Score each dimension 1-5 (5 = excellent),
writing a one-sentence reason first:
- persona_fidelity: the agent sounds like its configured role, worldview, traits and personality dimensions.
- responsiveness: each reply answers what the user actually asked and uses earlier turns.
- substance: concrete and useful, not generic advice.
- format_fit: conversational length, complete sentences, no Markdown syntax, not truncated."""


def persona_text(personas: dict[str, Any]) -> str:
    return json.dumps(list(personas.values()), ensure_ascii=False, indent=1)


def group_transcript(scenario: dict[str, Any]) -> str:
    lines = [f"Background: {scenario['background']}", f"User question: {scenario['prompt']}", ""]
    for m in scenario["messages"]:
        lines += [f"[{m['name']} used tool] {tool}" for tool in m.get("tools", [])]
        lines.append(f"[{m['name']}] {m['content']}")
    if scenario.get("error"):
        lines.append(f"[system error] {scenario['error']}")
    return "\n".join(lines)


def direct_transcript(scenario: dict[str, Any]) -> str:
    lines = [f"Agent: {scenario['agent_id']}"]
    for turn in scenario["turns"]:
        lines += [f"[user] {turn['user']}", f"[agent] {turn['reply']}"]
    if scenario.get("error"):
        lines.append(f"[system error] {scenario['error']}")
    return "\n".join(lines)


async def ask_judge(client: Any, system: str, content: str, schema: type[BaseModel]) -> BaseModel:
    response = await client.messages.parse(
        model=JUDGE_MODEL,
        max_tokens=4000,
        system=system,
        messages=[{"role": "user", "content": content}],
        output_format=schema,
    )
    return response.parsed_output


async def judge(args: argparse.Namespace) -> None:
    import anthropic

    data = json.loads(Path(args.file).read_text(encoding="utf-8"))
    client = anthropic.AsyncAnthropic()
    semaphore = asyncio.Semaphore(4)
    personas = persona_text(data["personas"])

    async def grade(kind: str, scenario: dict[str, Any]) -> tuple[str, str, dict[str, int]]:
        async with semaphore:
            if kind == "group":
                verdict = await ask_judge(client, GROUP_RUBRIC, f"Personas:\n{personas}\n\n{group_transcript(scenario)}",
                                          GroupVerdict)
            else:
                persona = json.dumps(data["personas"][scenario["agent_id"]], ensure_ascii=False)
                verdict = await ask_judge(client, DIRECT_RUBRIC, f"Persona:\n{persona}\n\n{direct_transcript(scenario)}",
                                          DirectVerdict)
            scores = {name: max(1, min(5, dim.score)) for name, dim in verdict}
            scenario["judge"] = verdict.model_dump()
            return kind, scenario["id"], scores

    graded = await asyncio.gather(*(grade("group", s) for s in data["group"]),
                                  *(grade("direct", s) for s in data["direct"]))
    Path(args.file).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    for kind in ("group", "direct"):
        rows = [scores for item_kind, _, scores in graded if item_kind == kind]
        if not rows:
            continue
        means = {name: statistics.mean(row[name] for row in rows) for name in rows[0]}
        overall = statistics.mean(means.values())
        print(f"[{data['label']}] {kind}: overall={overall:.2f}  " + "  ".join(f"{k}={v:.2f}" for k, v in means.items()))
        for item_kind, scenario_id, scores in graded:
            if item_kind == kind:
                print(f"    {scenario_id:<18} " + " ".join(str(v) for v in scores.values()))


async def compare(args: argparse.Namespace) -> None:
    import anthropic

    a = json.loads(Path(args.a).read_text(encoding="utf-8"))
    b = json.loads(Path(args.b).read_text(encoding="utf-8"))
    client = anthropic.AsyncAnthropic()
    semaphore = asyncio.Semaphore(4)
    rng = random.Random(7)
    system = ("Two transcripts answer the same scenario in ComMan, a character-agent studio whose replies are shown as "
              "plain-text chat bubbles. Pick the one a user would find better overall: persona fidelity, real "
              "engagement between speakers, specific substance, and chat-appropriate format. Reason briefly, then "
              "choose A, B or tie.")
    personas = persona_text(a["personas"])

    async def pair(kind: str, left: dict[str, Any], right: dict[str, Any]) -> str:
        async with semaphore:
            render = group_transcript if kind == "group" else direct_transcript
            flipped = rng.random() < 0.5
            first, second = (right, left) if flipped else (left, right)
            content = f"Personas:\n{personas}\n\n=== Transcript A ===\n{render(first)}\n\n=== Transcript B ===\n{render(second)}"
            verdict = await ask_judge(client, system, content, PairVerdict)
            if verdict.winner == "tie":
                return "tie"
            return ("b" if verdict.winner == "A" else "a") if flipped else ("a" if verdict.winner == "A" else "b")

    jobs = []
    for kind in ("group", "direct"):
        right = {item["id"]: item for item in b[kind]}
        jobs += [(kind, item["id"], pair(kind, item, right[item["id"]])) for item in a[kind] if item["id"] in right]
    outcomes = await asyncio.gather(*(job for _, _, job in jobs))
    for (kind, scenario_id, _), outcome in zip(jobs, outcomes):
        print(f"  {kind:<6} {scenario_id:<18} winner={ {'a': a['label'], 'b': b['label'], 'tie': 'tie'}[outcome] }")
    print(f"{a['label']} wins {outcomes.count('a')}, {b['label']} wins {outcomes.count('b')}, ties {outcomes.count('tie')}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    run_parser = commands.add_parser("run")
    run_parser.add_argument("--label", required=True)
    run_parser.add_argument("--model")
    run_parser.add_argument("--concurrency", type=int, default=3)
    judge_parser = commands.add_parser("judge")
    judge_parser.add_argument("file")
    compare_parser = commands.add_parser("compare")
    compare_parser.add_argument("a")
    compare_parser.add_argument("b")
    args = parser.parse_args()
    asyncio.run({"run": run, "judge": judge, "compare": compare}[args.command](args))


if __name__ == "__main__":
    main()
