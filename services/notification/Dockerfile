FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/web/package.json ./apps/web/
COPY services/api/package.json ./services/api/
COPY services/payment/package.json ./services/payment/
COPY services/notification/package.json ./services/notification/

RUN npm ci --omit=dev

COPY packages/shared ./packages/shared
COPY services/notification ./services/notification

WORKDIR /app/services/notification
EXPOSE 3003
CMD ["npm", "run", "start"]
