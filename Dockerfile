# Issa car game — one container serves the game + online server.
FROM node:20-alpine
WORKDIR /game
COPY . .
ENV PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1
CMD ["node", "online/server.js"]
