mkdir linkedin-mcp && cd linkedin-mcp
npm init -y

npm install @modelcontextprotocol/sdk zod playwright playwright-extra \
  playwright-extra-plugin-stealth express cookie-parser uuid pino

npm install -D typescript @types/node @types/express ts-node nodemon

npx playwright install chromium

npx tsc --init