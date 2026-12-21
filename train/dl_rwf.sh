#!/bin/bash
cd /Users/amanpandit/Desktop/Guardrails/data/crime/raw_rwf
cat /Users/amanpandit/Desktop/Guardrails/train/rwf_files.txt | xargs -P3 -I{} bash -c 'f="{}"; o="${f#data/}"; mkdir -p "$(dirname "$o")"; [ -s "$o" ] || curl -sL --fail --retry 5 --retry-delay 3 --retry-all-errors -o "$o" "https://huggingface.co/datasets/A1mal/RWF-2000-Dataset/resolve/main/$(echo "$f" | sed "s/ /%20/g")"'
echo done > /Users/amanpandit/Desktop/Guardrails/data/crime/dl_done_rwf.txt
