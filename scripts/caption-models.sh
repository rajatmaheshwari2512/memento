#!/bin/sh
# On the big caption machine: run N copies of the caption model (llama-server), T threads each,
# P photos at once each, on ports 8080 upwards.
#   sh caption-models.sh 8 8 1                  # 8 copies x 8 threads, listening on 127.0.0.1
#   HOST=<private-address> sh caption-models.sh 8 8 1   # listening on the machine's private network address
# HOST is the address the models listen on (default 127.0.0.1). Never use a public address.
# Needs Docker. Before the first run, download the model's image part (the F16 file) once:
#   sudo docker run --rm -v llama-cache:/root/.cache alpine wget -q -O /root/.cache/mmproj-F16.gguf \
#     https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/mmproj-F16.gguf
# Run it again to restart the copies with other numbers. Each copy uses about 2.5 GB of memory.
N=$1; T=$2; P=$3
HOST=${HOST:-127.0.0.1}
LLAMA=ghcr.io/ggml-org/llama.cpp:server@sha256:5b43086e3ba7ea5794d72904654f6cd41224a9b1c6ac0398f4940ee380d30f23
sudo docker rm -f $(sudo docker ps -aq --filter name=llama-) >/dev/null 2>&1
i=0; while [ $i -lt $N ]; do
  sudo docker run -d --name llama-$i --restart unless-stopped --network host -v llama-cache:/root/.cache $LLAMA \
    -hf unsloth/Qwen3.5-2B-GGUF:Q4_K_M --no-mmproj-auto -mm /root/.cache/mmproj-F16.gguf \
    --host $HOST --port $((8080 + i)) --image-max-tokens 400 --reasoning off -np $P -c $((4096 * P)) -t $T --cache-ram 0 >/dev/null
  i=$((i + 1)); done
i=0; while [ $i -lt $N ]; do until curl -sf http://$HOST:$((8080 + i))/health >/dev/null; do sleep 2; done; i=$((i + 1)); done
sudo docker logs llama-0 2>&1 | grep -o "loaded multimodal model.*" | head -1
