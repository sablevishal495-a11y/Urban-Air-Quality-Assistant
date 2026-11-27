# Small, dependency-free image for Google Cloud Run.
FROM node:22-alpine
ENV NODE_ENV=production PORT=8080 TRUST_PROXY=1
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
