#!/bin/sh
# Deux rôles, deux conteneurs (deploy/compose.yaml) :
#   telecharger : prend le modèle une fois chez son éditeur et vérifie son empreinte ; il a Internet, jamais un vocal ;
#   servir      : écoute les vocaux ; il n'a pas Internet.
set -eu

model="${TRANSCRIPTION_MODEL:-large-v3-turbo-q5_0}"
# Empreintes publiées avec les modèles : https://huggingface.co/ggerganov/whisper.cpp
case "$model" in
  large-v3-turbo-q5_0) sha1=e050f7970618a659205450ad97eb95a18d69c9ee ;;
  medium-q5_0) sha1=7718d4c1ec62ca96998f058114db98236937490e ;;
  small-q5_1) sha1=6fe57ddcfdd1c6b07cdcc73aaf620810ce5fc771 ;;
  *)
    echo "Modèle inconnu : $model (large-v3-turbo-q5_0, medium-q5_0 ou small-q5_1)." >&2
    exit 1
    ;;
esac
file="/modeles/ggml-$model.bin"
intact() { echo "$sha1  $1" | sha1sum -c --status; }

case "${1:-servir}" in
  telecharger)
    if [ -f "$file" ] && intact "$file"; then
      echo "Modèle $model : déjà là, intact."
      exit 0
    fi
    echo "Modèle $model : téléchargement…"
    curl -fsSL --retry 5 --retry-delay 5 -o "$file.partiel" "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-$model.bin"
    if ! intact "$file.partiel"; then
      rm -f "$file.partiel"
      echo "Modèle $model : l'empreinte ne correspond pas, fichier refusé." >&2
      exit 1
    fi
    chmod 0644 "$file.partiel"
    mv "$file.partiel" "$file"
    echo "Modèle $model : prêt."
    ;;
  servir)
    [ -r "$file" ] || { echo "Modèle $model absent : lancer d'abord le service transcription-modele." >&2; exit 1; }
    threads=$(($(nproc) - 1))
    [ "$threads" -ge 1 ] || threads=1
    [ "$threads" -le 8 ] || threads=8
    # Le serveur laisse le son sur place quand il n'arrive pas à le convertir : /tmp est en mémoire, et se vide ici.
    (while sleep 300; do find /tmp -type f -mmin +45 -delete; done) &
    # La sortie standard porte les étiquettes des sons (titre, auteur) que ffmpeg recopie : elle ne va dans aucun journal.
    exec nice -n 10 whisper-server --host 0.0.0.0 --port 8080 -m "$file" -l auto -t "$threads" --convert --tmp-dir /tmp > /dev/null
    ;;
  *)
    echo "Usage : transcription.sh telecharger | servir" >&2
    exit 1
    ;;
esac
