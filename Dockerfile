FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY backend/package.json backend/package-lock.json ./backend/
RUN npm ci --omit=dev --prefix ./backend

COPY . .

EXPOSE 3000
CMD ["sh", "-c", "node backend/scripts/init-db.js && npm --prefix backend start"]
