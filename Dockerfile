FROM node:24-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY public ./public
USER node
ENV PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- "http://127.0.0.1:$PORT/health" || exit 1
CMD ["node", "server.mjs"]
