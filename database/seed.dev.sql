-- seed.dev.sql
-- Datos sintéticos EXCLUSIVAMENTE para desarrollo y pruebas locales (sin PII ni datos corporativos reales)

INSERT INTO public.roles (id, nombre, descripcion) VALUES
  ('admin', 'Administrador TIC', 'Acceso total al sistema, parametrización y auditoría'),
  ('compras', 'Gestor de Compras', 'Gestión de solicitudes, órdenes de compra, pagos y remisiones'),
  ('soporte_tic', 'Soporte e Inventario TIC', 'Recepción, hojas de vida, inventario y mantenimiento'),
  ('aprobador', 'Aprobador Ejecutivo', 'Aprobación, observación o rechazo de órdenes de compra'),
  ('consulta', 'Auditor / Solo Consulta', 'Lectura de tableros, inventarios y trazabilidad sin mutaciones')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.permissions (id, grupo, descripcion) VALUES
  ('panel:view', 'General', 'Acceso al panel interno'),
  ('solicitudes:view', 'Compras', 'Consultar solicitudes'),
  ('solicitudes:advance', 'Compras', 'Avanzar o retroceder pasos de solicitudes'),
  ('solicitudes:cancel', 'Compras', 'Cancelar solicitudes'),
  ('oc:view', 'Compras', 'Ver órdenes de compra y pagos'),
  ('oc:manage', 'Compras', 'Crear y editar órdenes de compra y pagos'),
  ('remisiones:manage', 'Compras', 'Registrar y verificar remisiones'),
  ('inventario:view', 'Inventario', 'Ver inventario y mantenimientos'),
  ('inventario:create', 'Inventario', 'Registrar equipos en inventario y actas'),
  ('inventario:edit_critical', 'Inventario', 'Editar campos críticos y reasignar activos'),
  ('inventario:baja', 'Inventario', 'Dar de baja activos'),
  ('mantenimiento:manage', 'Inventario', 'Registrar mantenimientos y fallas'),
  ('aprobaciones:decide', 'Gobierno', 'Aprobar, observar o rechazar OCs'),
  ('admin:empresas:view', 'Parametrización y Auditoría', 'Ver empresas y consecutivos'),
  ('admin:empresas:manage', 'Parametrización y Auditoría', 'Crear y editar empresas y consecutivos'),
  ('admin:equipos:view', 'Parametrización y Auditoría', 'Ver catálogo de equipos'),
  ('admin:equipos:manage', 'Parametrización y Auditoría', 'Crear y editar catálogo de equipos'),
  ('admin:proveedores:view', 'Parametrización y Auditoría', 'Ver proveedores'),
  ('admin:proveedores:manage', 'Parametrización y Auditoría', 'Crear y editar proveedores'),
  ('admin:roles:view', 'Parametrización y Auditoría', 'Ver roles y permisos (RBAC)'),
  ('admin:roles:manage', 'Parametrización y Auditoría', 'Editar roles y permisos (RBAC)'),
  ('admin:users:view', 'Parametrización y Auditoría', 'Ver usuarios y permisos individuales'),
  ('admin:users:manage', 'Parametrización y Auditoría', 'Gestionar accesos y permisos por usuario'),
  ('auditoria:view', 'Parametrización y Auditoría', 'Consultar bitácora inmutable de auditoría')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id) VALUES
  ('compras', 'panel:view'), ('compras', 'solicitudes:view'), ('compras', 'solicitudes:advance'),
  ('compras', 'solicitudes:cancel'), ('compras', 'oc:view'), ('compras', 'oc:manage'),
  ('compras', 'remisiones:manage'),
  ('soporte_tic', 'panel:view'), ('soporte_tic', 'solicitudes:view'), ('soporte_tic', 'remisiones:manage'),
  ('soporte_tic', 'inventario:view'), ('soporte_tic', 'inventario:create'), ('soporte_tic', 'mantenimiento:manage'),
  ('aprobador', 'panel:view'), ('aprobador', 'solicitudes:view'), ('aprobador', 'oc:view'), ('aprobador', 'aprobaciones:decide'),
  ('consulta', 'panel:view'), ('consulta', 'solicitudes:view'), ('consulta', 'oc:view'),
  ('consulta', 'inventario:view'), ('consulta', 'auditoria:view')
ON CONFLICT DO NOTHING;

INSERT INTO public.empresas (nombre, nit, prefijo_inventario, consecutivo_actual, garantia_defecto_meses) VALUES
  ('Empresa Demo S.A.S.', '900000001-1', 'EDM', 102, 24),
  ('Logística Prueba S.A.', '900000002-2', 'LPR', 45, 12)
ON CONFLICT (nit) DO NOTHING;

INSERT INTO public.catalogo_equipos (nombre, categoria) VALUES
  ('Computador Portátil', 'principal'),
  ('Computador de Escritorio', 'principal'),
  ('Monitor 24 Pulgadas', 'principal'),
  ('Impresora Multifuncional', 'principal'),
  ('Switch de Red', 'principal'),
  ('Mouse Inalámbrico', 'adicional'),
  ('Teclado USB', 'adicional'),
  ('Diadema Corporativa', 'adicional'),
  ('Soporte Técnico Especializado', 'servicio')
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO public.proveedores (razon_social, nit, direccion, telefono, correo) VALUES
  ('Tecnología Demo Ltda.', '800111222-3', 'Calle Ficticia 10 # 20-30', '6010001122', 'ventas@tecnologiademo.example'),
  ('Redes y Periféricos Prueba S.A.S.', '800333444-5', 'Carrera Ejemplo 45 # 12-08', '6040003344', 'contacto@redesprueba.example')
ON CONFLICT (nit) DO NOTHING;
