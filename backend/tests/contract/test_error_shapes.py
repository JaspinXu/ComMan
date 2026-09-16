from backend.tests.contract.support import ContractTestCase


class ErrorShapesTest(ContractTestCase):
    def assert_error(self, response, status: int, detail: str) -> None:
        self.assertEqual(response.status_code, status)
        self.assertEqual(response.json(), {"detail": detail})

    def test_missing_resources_return_404(self) -> None:
        self.assert_error(self.client.get("/api/runs/missing"), 404, "Run not found")
        self.assert_error(self.client.delete("/api/agents/missing"), 404, "Agent not found")
        self.assert_error(self.client.get("/api/agent-images/missing.png"), 404, "Image not found")

    def test_duplicate_agent_and_last_agent_deletion_return_409(self) -> None:
        agents = self.client.get("/api/agents").json()
        self.assert_error(self.client.post("/api/agents", json=agents[0]), 409, "Agent ID already exists")
        for agent in agents[:-1]:
            response = self.client.delete(f"/api/agents/{agent['id']}")
            self.assertEqual(response.status_code, 204)
            self.assertEqual(response.content, b"")
        self.assert_error(self.client.delete(f"/api/agents/{agents[-1]['id']}"), 409, "At least one Agent must remain")
        self.assertEqual(len(self.client.get("/api/agents").json()), 1)

    def test_mismatched_id_and_invalid_arithmetic_return_400(self) -> None:
        agent = self.client.get("/api/agents").json()[0]
        self.assert_error(self.client.put("/api/agents/wrong", json=agent), 400, "Path and payload agent IDs differ")
        self.assert_error(
            self.client.post(
                "/api/tools/calculator/execute",
                json={
                    "agent_id": "linxi",
                    "arguments": {"expression": "1 / 0"},
                },
            ),
            400,
            "division by zero",
        )

    def test_unauthorized_tool_returns_403(self) -> None:
        self.assert_error(
            self.client.post(
                "/api/tools/calculator/execute",
                json={
                    "agent_id": "shenzhi",
                    "arguments": {"expression": "1 + 1"},
                },
            ),
            403,
            "Tool is not authorized for this agent",
        )
