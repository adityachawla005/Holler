FROM node:20-alpine

WORKDIR /app

# Copy workspace root manifests for caching
COPY package.json package-lock.json ./
COPY server/package.json ./server/

# Install only server workspace deps
RUN npm ci --workspace=server --ignore-scripts

COPY server ./server

# Build TypeScript
RUN npm run build -w server

EXPOSE 3001 3002

CMD ["node", "server/dist/index.js"]
