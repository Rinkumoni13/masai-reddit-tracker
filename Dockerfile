FROM node:22-alpine
WORKDIR /app
COPY index.html styles.css app.js core.js data.js tones.json server.js service.js store.js vercel.json package.json ./
RUN mkdir data && chown node data
USER node
ENV DATA_DIR=/app/data
VOLUME /app/data
EXPOSE 3000
CMD ["node","server.js"]
