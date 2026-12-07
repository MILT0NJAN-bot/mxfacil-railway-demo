FROM node:22-bookworm-slim AS build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY frontend/ ./
ARG VITE_STRIPE_PUBLIC_KEY=""
ARG VITE_PAYPAL_CLIENT_ID=""
ENV VITE_API_URL="" VITE_STRIPE_PUBLIC_KEY=$VITE_STRIPE_PUBLIC_KEY VITE_PAYPAL_CLIENT_ID=$VITE_PAYPAL_CLIENT_ID
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/ ./
COPY --from=build /app/frontend/dist /app/frontend/dist
ENV NODE_ENV=production SERVE_FRONTEND=true
CMD ["node", "src/server.js"]
