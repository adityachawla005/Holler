FROM node:20-alpine

WORKDIR /app

# Copy workspace root manifests for caching
COPY package.json package-lock.json ./
COPY dashboard/package.json ./dashboard/

# Install only dashboard workspace deps
RUN npm ci --workspace=dashboard --ignore-scripts

COPY dashboard ./dashboard

# Build for production
RUN npm run build -w dashboard

# Serve the built output with a lightweight static server
RUN npm install -g serve

EXPOSE 5173

CMD ["serve", "-s", "dashboard/dist", "-l", "5173"]
