FROM node:22-bookworm-slim
ENV DISPLAY=:91 LANG=C.UTF-8 HOME=/home/node
RUN mkdir -p /etc/ssl/certs && node -p "require('tls').rootCertificates.join('\\n')" > /etc/ssl/certs/ca-certificates.crt
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources && \
    apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates git python3 python3-pil python3-xlib xvfb openbox xterm xdotool xclip \
      x11-xserver-utils x11-utils fonts-dejavu-core fonts-noto-cjk dbus-x11 mousepad firefox-esr && \
    rm -rf /var/lib/apt/lists/*
RUN npm install --global @openai/codex@0.180.0 @anthropic-ai/claude-code@2.1.358 opencode-ai@1.19.6 && npm cache clean --force
RUN chown -R node:node /home/node
USER node
WORKDIR /home/node
CMD ["sleep","infinity"]
