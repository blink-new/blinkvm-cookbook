# /// script
# requires-python = ">=3.10"
# dependencies = ["mcp==2.3.0"]
# ///
import asyncio
import os
import re
from pathlib import Path

from mcp import Client, StdioServerParameters
from mcp.types import TextContent


async def main():
    server = StdioServerParameters(
        command=str(Path(__file__).parent / "node_modules/.bin/blinkvm-mcp"),
        env=os.environ.copy(),
    )
    async with Client(server) as client:
        names = [tool.name for tool in (await client.list_tools()).tools]
        print("Available tools:")
        for i in range(0, len(names), 5):
            print(", ".join(names[i : i + 5]))
        if "run" not in names:
            raise RuntimeError("The run tool needs create, exec and lifecycle permissions.")

        command = """python3 -c 'from itertools import permutations
cities = ["NYC", "SFO", "LAX", "SEA"]
print(len(list(permutations(cities, 2))), "unique routes")'"""
        result = await client.call_tool("run", {"command": command, "timeoutSeconds": 30})
        output = "\n".join(part.text for part in result.content if isinstance(part, TextContent))
        print(re.sub(r" · (\S+ deleted)$", r"\n\1", output))
        if result.is_error or not output.startswith("exit code 0\n"):
            raise RuntimeError("Sandbox command failed")


asyncio.run(main())
