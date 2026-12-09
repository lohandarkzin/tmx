FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY . .
RUN mkdir -p data uploads
EXPOSE 3000
ENV NODE_ENV=production PORT=3000
CMD ["node", "server/index.js"]
