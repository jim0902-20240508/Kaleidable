import sys

from server.build.engine import main
from server.system.venv import venv_exit_code

if __name__ == '__main__':
    code = venv_exit_code(__file__)
    if code is not None:
        sys.exit(code)
    main()
