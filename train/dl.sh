#!/bin/bash
# downloads datasets into separate dirs
cd /Users/amanpandit/Desktop/Guardrails/data/crime
curl -sL -o raw_road/roadcrime.zip "https://data.mendeley.com/public-files/datasets/zck95d5zs7/files/b4a47252-5386-4592-8791-15a0e01b49c5/file_downloaded" 
(cd raw_road && shasum -a 256 roadcrime.zip > sha.txt)
curl -sL -o raw_acc/data.zip "https://huggingface.co/datasets/sherlockab/accident-detection-from-cctv-footage/resolve/main/data.zip"
echo done > dl_done1.txt
