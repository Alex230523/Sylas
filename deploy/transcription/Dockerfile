# ──────────────────────────────────────────────────────────────────────────
# Moteur local de transcription des vocaux (V7, étape 17B, ADR 0066).
#
# whisper.cpp (licence MIT), construit depuis son dépôt officiel : une image
# publiée par architecture existe, mais sans version stable ; ici, le commit
# demandé EST la vérification (git refuse un contenu qui ne lui correspond pas),
# et la même recette sert au Mac (arm64), au NAS et au serveur (x86-64).
#
# Mise à jour : prendre le commit d'une version publiée
#   git ls-remote https://github.com/ggml-org/whisper.cpp 'refs/tags/v*^{}'
# puis relancer la mesure du runbook docs/runbooks/transcription-des-vocaux.md.
# ──────────────────────────────────────────────────────────────────────────
FROM debian:trixie-slim AS build
# v1.9.6
ARG WHISPER_COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git cmake make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git init -q . \
 && git fetch -q --depth 1 https://github.com/ggml-org/whisper.cpp "$WHISPER_COMMIT" \
 && git checkout -q FETCH_HEAD \
 && test "$(git rev-parse HEAD)" = "$WHISPER_COMMIT"
# x86-64 : réglé pour la machine qui construit, qui est celle qui sert. arm64 : jeu d'instructions fixé (tout Mac à puce
# Apple l'a), parce que la détection automatique se trompe dans la machine virtuelle de Docker Desktop.
RUN case "$(uname -m)" in \
      aarch64) cpu="-DGGML_NATIVE=OFF -DGGML_CPU_ARM_ARCH=armv8.2-a+fp16+dotprod" ;; \
      *) cpu="-DGGML_NATIVE=ON" ;; \
    esac \
 && cmake -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF $cpu \
 && cmake --build build -j "$(nproc)" --target whisper-server

FROM debian:trixie-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg libgomp1 libstdc++6 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/build/bin/whisper-server /usr/local/bin/whisper-server
COPY transcription.sh /usr/local/bin/transcription.sh
RUN chmod 0755 /usr/local/bin/transcription.sh
USER 1000:1000
WORKDIR /tmp
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["curl", "-fsS", "-o", "/dev/null", "http://127.0.0.1:8080/health"]
ENTRYPOINT ["/usr/local/bin/transcription.sh"]
CMD ["servir"]
