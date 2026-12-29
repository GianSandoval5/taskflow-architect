FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --disable-pip-version-check --no-cache-dir -r requirements.txt && useradd --system --no-create-home worker
COPY *.py start.sh ./
USER worker
CMD ["sh","start.sh"]
