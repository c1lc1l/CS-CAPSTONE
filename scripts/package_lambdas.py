"""
package_lambdas.py

Builds the deployment zips for the Lambda handlers. AWS expects the handler module to be
`lambda_function`, so each source file is zipped under that name; forgetting to rename it is
the usual cause of `Runtime.ImportModuleError: No module named 'lambda_function'`.

    python scripts/package_lambdas.py

Writes aws/lambda/<handler>.zip (git-ignored) and prints the matching deploy commands.
Refuses to package a handler that does not parse, lacks `lambda_handler`, or, for the three
data handlers, is missing the authentication block.
"""

from __future__ import annotations

import ast
import sys
import zipfile
from pathlib import Path

LAMBDA_DIR = Path(__file__).resolve().parent.parent / "aws" / "lambda"

# source file -> deployed function name
HANDLERS = {
    "runa_audit_handler.py": "runa_audit_handler",
    "runa_policy_handler.py": "runa_policy_handler",
    "runa_approvals_handler.py": "runa_approvals_handler",
    "runa_ai_task_handler.py": "runa-ai-task",
}
SECURED = {"runa_audit_handler.py", "runa_policy_handler.py", "runa_approvals_handler.py"}


def check(path: Path) -> list[str]:
    problems = []
    text = path.read_text(encoding="utf-8")
    try:
        tree = ast.parse(text)
    except SyntaxError as e:
        return [f"{path.name}: does not parse ({e})"]
    if not any(isinstance(n, ast.FunctionDef) and n.name == "lambda_handler" for n in tree.body):
        problems.append(f"{path.name}: no lambda_handler function")
    if path.name in SECURED and "BEGIN RUNA AUTH" not in text:
        problems.append(f"{path.name}: authentication block is missing")
    return problems


def main() -> int:
    problems = [p for name in HANDLERS for p in check(LAMBDA_DIR / name)]
    if problems:
        for p in problems:
            print(f"FAIL  {p}")
        return 1

    print("Packaged:")
    for name, function in HANDLERS.items():
        out = LAMBDA_DIR / (Path(name).stem + ".zip")
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(LAMBDA_DIR / name, arcname="lambda_function.py")
        print(f"  {out.relative_to(LAMBDA_DIR.parent.parent)}  ->  {function}")

    print("\nDeploy (replace <profile>):")
    for name, function in HANDLERS.items():
        zip_name = Path(name).stem + ".zip"
        print(
            f"  aws lambda update-function-code --profile <profile> --region ap-southeast-1 "
            f"--function-name {function} --zip-file fileb://aws/lambda/{zip_name}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
