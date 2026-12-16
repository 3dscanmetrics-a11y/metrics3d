-- Hybrid TLS+SLAM vs. Strict TLS Progressive Pricing v2
INSERT OR REPLACE INTO pricing_config (id, config_json, updated_at) VALUES (
  1,
  '{
    "pricing_version": 2,
    "area_tiers": [
      { "max_area": 200, "rate": 18.0 },
      { "max_area": 1000, "rate": 13.0 },
      { "max_area": 5000, "rate": 7.5 },
      { "max_area": 10000, "rate": 5.5 },
      { "max_area": null, "rate": 4.0 }
    ],
    "site_multipliers": {
      "Commercial/Retail/Residential": 1.0,
      "Civil Infrastructure": 1.2,
      "Industrial Facility / Plant": 1.5,
      "Mining (Surface)": 1.5,
      "Mining (Underground)": 2.0
    },
    "processing_base": 0.2,
    "deliverable_multipliers": {
      "raw": 0.0,
      "viewer": 0.1,
      "cad": 0.5,
      "topo": 0.4,
      "bim": 1.2
    },
    "flat_fee": 2500,
    "floor": 4500,
    "access_multipliers": {
      "Standard business hours only": 1.0,
      "After-hours / Weekend work required": 1.15,
      "High-security clearance / Escort required": 1.2,
      "Operational plant/mine site": 1.25,
      "Operational plant/mine site (Simultaneous ops)": 1.25
    },
    "accuracy_multipliers": {
      "Standard": 0.75,
      "High Precision": 1.2
    },
    "capture_sqm_per_day": {
      "Standard": 3000,
      "High Precision": 1400
    },
    "lod_multipliers": {
      "100": 0.6,
      "200": 0.8,
      "300": 1.0,
      "400": 1.35
    },
    "discipline_multipliers": {
      "architectural": 1.0,
      "structural": 0.25,
      "mep": 0.45,
      "site": 0.15
    }
  }',
  datetime('now')
);
