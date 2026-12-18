FROM node:24-slim
WORKDIR /app
# Dependencies first: this layer is reused from the cache until package-lock.json changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
CMD ["node", "src/server.js"]
