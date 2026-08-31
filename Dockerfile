FROM node:20-alpine

# Create app directory inside container
WORKDIR /usr/src/app

# Copy package descriptors
COPY package*.json ./

# Install npm production dependencies
RUN npm install --only=production

# Copy application source code
COPY . .

# Expose app port
EXPOSE 8000

# Start application server
CMD ["npm", "start"]
