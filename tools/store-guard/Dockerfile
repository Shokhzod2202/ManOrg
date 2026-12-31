FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY store_guard store_guard
RUN useradd --uid 1000 guard && mkdir /data && chown guard /data
USER guard
CMD ["python", "-m", "store_guard"]
