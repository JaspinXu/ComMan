import unittest

from backend.imagegen import portrait_prompt
from backend.models import CustomAttribute
from backend.prompts import direct_chat_system_prompt, system_prompt
from backend.seed import SEED_AGENTS
from backend.tests.contract.support import GOLDEN
from backend.tools import ToolRegistry

BACKGROUND = "共同背景：验证产品假设。\n保留第二行。"


def prompt_cases():
    empty = SEED_AGENTS[0].model_copy(
        update={
            "quote": "",
            "outfit": "",
            "worldview": "",
            "traits": [],
            "custom_attributes": [],
            "tools": [],
        }
    )
    whitespace = empty.model_copy(
        update={
            "traits": ["", " 严谨 "],
            "tools": ["unknown", "calculator"],
            "custom_attributes": [
                CustomAttribute(name="  ", content="\t"),
                CustomAttribute(name=" 名称 ", content=" 内容\n第二行 "),
                CustomAttribute(name="", content=" 仅内容 "),
                CustomAttribute(name=" 仅名称 ", content=""),
            ],
        }
    )
    return {**{agent.id: agent for agent in SEED_AGENTS}, "empty": empty, "whitespace": whitespace}


class PromptGoldenTest(unittest.TestCase):
    def test_prompts_preserve_all_persona_fields_and_exact_formatting(self) -> None:
        tools = ToolRegistry()
        for case, agent in prompt_cases().items():
            outputs = {
                "group": system_prompt(agent, BACKGROUND, tools),
                "direct": direct_chat_system_prompt(agent, tools),
                "portrait": portrait_prompt(agent),
            }
            for kind, actual in outputs.items():
                with self.subTest(case=case, kind=kind):
                    self.assertEqual(actual.encode("utf-8"), (GOLDEN / f"{case}.{kind}.txt").read_bytes())
