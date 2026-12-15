FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html style.css lightbox.js favicon.svg og-ru.png og-en.png robots.txt sitemap.xml /usr/share/nginx/html/
COPY en/ /usr/share/nginx/html/en/
COPY privacy/ /usr/share/nginx/html/privacy/
COPY terms/ /usr/share/nginx/html/terms/
COPY img/ /usr/share/nginx/html/img/
EXPOSE 80
HEALTHCHECK CMD wget -qO- http://127.0.0.1/healthz || exit 1
