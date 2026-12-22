#!/bin/sh
set -eu
jmeter -n -t catalog.jmx -l /tmp/report.csv -j /tmp/jmeter.log \
  -Jjmeter.save.saveservice.output_format=csv -Jjmeter.save.saveservice.print_field_names=true >&2
test "$(wc -l </tmp/report.csv)" -eq 6
cat /tmp/report.csv
echo '# end'
