{ python3Packages }:
python3Packages.buildPythonApplication {
  pname = "alanix-sports";
  version = "0.1.0";
  pyproject = true;
  src = ./.;
  build-system = [ python3Packages.setuptools ];
  dependencies = with python3Packages; [ fastapi uvicorn httpx ];
  nativeCheckInputs = [ python3Packages.pytestCheckHook ];
  pythonImportsCheck = [ "alanix_sports.app" ];
}
