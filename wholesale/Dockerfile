FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production DATABASE_FILE=/data/wholesale.db PORT=3000
VOLUME /data
EXPOSE 3000
CMD ["npm", "start"]
