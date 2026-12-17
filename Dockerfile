FROM node:22-alpine

# Create app directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci

# Copy all source files
COPY . .

# Build TypeScript
RUN npm run build
RUN npm prune --omit=dev

# App runs on port 8080
EXPOSE 8080

# Run the compiled JS
USER node
CMD ["npm", "start"]
