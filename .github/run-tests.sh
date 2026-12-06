#!/bin/sh
python -m unittest discover -s tests > test-output.txt 2>&1
status=$?
cat test-output.txt
if [ "$status" -ne 0 ]; then
  names=$(grep -E "^(FAIL|ERROR):" test-output.txt | cut -c1-160)
  detail=$(tail -n 25 test-output.txt)
  message=$(printf '%s\n%s' "$names" "$detail" | python -c "import sys; print(sys.stdin.read().replace('%', '%25').replace('\r', '').replace('\n', '%0A'))")
  echo "::error::$message"
fi
exit "$status"
