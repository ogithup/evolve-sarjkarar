FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 SARJKARAR_ROOT=/app
# PDF export (WeasyPrint needs Pango; DejaVu covers Turkish letters)
RUN apt-get update && apt-get install -y --no-install-recommends libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 \
      fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app/api
COPY api/pyproject.toml ./
RUN pip install --no-cache-dir "fastapi>=0.115" "uvicorn[standard]>=0.30" "pydantic>=2.7" "sqlalchemy>=2.0" \
      "geoalchemy2>=0.15" "alembic>=1.13" "psycopg[binary]>=3.2" "numpy>=1.26" "scipy>=1.13" "shapely>=2.0" \
      "pyproj>=3.6" "pyyaml>=6" "jinja2>=3.1" "pyjwt>=2.8" "SALib>=1.5" "python-multipart>=0.0.9" "requests>=2.32" \
      "pulp>=2.9,<4" "highspy>=1.9" "weasyprint>=62" "pytest>=8" "pytest-cov>=5" "httpx>=0.27" "hypothesis>=6"
COPY api/ ./
COPY pipeline/ /app/pipeline/
COPY config/ /app/config/
RUN pip install --no-cache-dir --no-deps -e .
EXPOSE 8000
CMD ["uvicorn", "sarjkarar.main:app", "--host", "0.0.0.0", "--port", "8000"]
