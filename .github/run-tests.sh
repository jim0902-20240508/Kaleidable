#!/bin/sh
python -m unittest discover -s tests > test-output.txt 2>&1
status=$?
cat test-output.txt
if [ "$status" -ne 0 ]; then
  message=$(tail -n 40 test-output.txt | python -c "import sys; print(sys.stdin.read().replace('%', '%25').replace('\r', '').replace('\n', '%0A'))")
  echo "::error::$message"
fi
exit "$status"
