"""Call the local read-only Probem MCP server from a terminal-capable client."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tool", nargs="?", default="probem_overview")
    parser.add_argument("arguments", nargs="?", default="{}", type=json.loads)
    args = parser.parse_args()
    if not isinstance(args.arguments, dict):
        parser.error("Tool arguments must be a JSON object.")
    root = Path(__file__).resolve().parents[1]
    binary = root / "src-tauri/target/debug/probem"
    if not binary.is_file() or not (root / ".probem/workspace.sqlite").is_file():
        sys.exit("Open the Probem project and build its desktop binary first.")
    token = subprocess.run(
        ["/usr/bin/secret-tool", "lookup", "application", "probem",
         "project", str(root), "client", "codex"],
        stdout=subprocess.PIPE, timeout=30,
    ).stdout.strip()
    if not token:
        sys.exit("Missing MCP token in the desktop keyring for this project.")
    with subprocess.Popen(
        [binary, "mcp", "--project", root],
        env={**os.environ, "PROBEM_MCP_TOKEN": token.decode()},
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
    ) as process:
        def send(method, params, request_id=None):
            message = {"jsonrpc": "2.0", "method": method, "params": params}
            if request_id is not None:
                message["id"] = request_id
            print(json.dumps(message), file=process.stdin, flush=True)
            if request_id is None:
                return
            line = process.stdout.readline()
            if not line:
                sys.exit("Probem MCP stopped. Check the project token and binary.")
            reply = json.loads(line)
            if reply.get("id") != request_id or "error" in reply:
                sys.exit(reply.get("error", {}).get("message", "Unexpected MCP response"))
            return reply["result"]

        send("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                            "clientInfo": {"name": "probem-read", "version": "1"}}, 1)
        send("notifications/initialized", {})
        tools = send("tools/list", {}, 2)["tools"]
        if args.tool == "tools":
            for tool in tools:
                print(tool["name"])
            return
        if not any(t["name"] == args.tool and t["annotations"]["readOnlyHint"] for t in tools):
            sys.exit("Choose a read-only tool from the tools list.")
        result = send("tools/call", {"name": args.tool, "arguments": args.arguments}, 3)
        for item in result["content"]:
            print(item["text"])
        if result.get("isError"):
            sys.exit(1)


if __name__ == "__main__":
    main()
