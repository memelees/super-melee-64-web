FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.js local-akaneia.js LICENSE ./
COPY public ./public
ENV HOST=0.0.0.0 PORT=8640
EXPOSE 8640
USER node
CMD ["node","server.js"]
