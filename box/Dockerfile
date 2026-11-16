FROM node:24-bookworm-slim AS box
ENV DEBIAN_FRONTEND=noninteractive PIP_BREAK_SYSTEM_PACKAGES=1 PIP_DISABLE_PIP_VERSION_CHECK=1 LANG=C.UTF-8
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl wget git jq unzip zip xz-utils less nano procps file tree \
      python3 python3-pip python3-venv python3-dev build-essential \
      sqlite3 poppler-utils ripgrep openssh-client rsync tzdata locales \
    && rm -rf /var/lib/apt/lists/* \
    && ln -sf /usr/bin/python3 /usr/local/bin/python
RUN pip3 install --no-cache-dir requests beautifulsoup4 pandas openpyxl python-docx pypdf matplotlib
ENV TZ=Europe/Berlin HOME=/home/node PIP_USER=1 NPM_CONFIG_PREFIX=/home/node/.npm-global PATH=/home/node/.local/bin:/home/node/.npm-global/bin:$PATH
RUN mkdir -p /workspace /home/node/.npm-global && chown -R node:node /workspace /home/node
USER node
WORKDIR /workspace
CMD ["sleep", "infinity"]

FROM box AS desktop
USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb fluxbox xdotool x11-utils imagemagick firefox-esr fonts-dejavu-core fonts-liberation xterm dbus-x11 \
    && rm -rf /var/lib/apt/lists/*
COPY --chmod=0755 desktop.sh /usr/local/bin/bibu-desktop
ENV DISPLAY=:99
USER node
CMD ["bibu-desktop"]
