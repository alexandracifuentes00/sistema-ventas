const express = require('express');
const { Pool } = require('pg');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static('public'));

// Configuración de la conexión a PostgreSQL
const pool = new Pool({
    user: 'postgres',          // Tu usuario de Postgres
    host: 'localhost',
    database: 'sistema_ventas', // Nombre de tu base de datos
    password: '6211',         // Tu contraseña
    port: 5432,
});

// Endpoint GET unificado basado en Query Strings y Filtros
app.get('/api', async (req, res) => {
    const { filtro, id, orden, rut } = req.query;

    try {
        // GET ?filtro=productos
        if (filtro === 'productos') {
            if (id) {
                const q = { text: 'SELECT * FROM productos WHERE id_producto = $1', values: [id] };
                const { rows } = await pool.query(q);
                return res.json(rows[0] || null);
            }
            if (orden) {
                const q = { 
                    text: `SELECT p.*, lp.cantidad_producto FROM lista_productos lp 
                            JOIN productos p ON lp.id_producto = p.id_producto 
                            WHERE lp.id_orden = $1`, 
                    values: [orden] 
                };
                const { rows } = await pool.query(q);
                return res.json(rows);
            }
            const { rows } = await pool.query('SELECT * FROM productos ORDER BY id_producto');
            return res.json(rows);
        }

        // GET ?filtro=ordenes&rut=<rut>
        if (filtro === 'ordenes' && rut) {
            const q = { text: 'SELECT * FROM orden WHERE rut = $1 ORDER BY id_orden DESC', values: [rut] };
            const { rows } = await pool.query(q);
            return res.json(rows);
        }

        // GET ?filtro=clientes
        if (filtro === 'clientes') {
            if (rut) {
                const q = { text: 'SELECT * FROM clientes WHERE rut = $1', values: [rut] };
                const { rows } = await pool.query(q);
                return res.json(rows[0] || null);
            }
            const { rows } = await pool.query('SELECT * FROM clientes');
            return res.json(rows);
        }

        // GET ?filtro=direcciones&rut=<rut>
        if (filtro === 'direcciones' && rut) {
            const q = { text: 'SELECT * FROM direcciones WHERE rut = $1', values: [rut] };
            const { rows } = await pool.query(q);
            return res.json(rows);
        }

        // GET ?filtro=despachos&orden=<id>
        if (filtro === 'despachos' && orden) {
            const q = { text: 'SELECT * FROM despachos WHERE id_orden = $1', values: [orden] };
            const { rows } = await pool.query(q);
            return res.json(rows[0] || null);
        }

        return res.status(400).json({ error: 'Filtro o parámetros no válidos.' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// POST /orden -> Bloque Transaccional con control de Stock
app.post('/orden', async (req, res) => {
    const { rut, id_direccion, precio_total, items } = req.body;

    if (!rut || !id_direccion || !items || items.length === 0) {
        return res.status(400).json({ ok: false, mensaje: 'Datos de la orden incompletos.' });
    }

    const client = await pool.connect();

    try {
        // 1. Iniciar Transacción
        await client.query('BEGIN');

        // 2. Insertar Orden
        const queryOrden = {
            text: 'INSERT INTO orden (rut, id_direccion, precio_total) VALUES ($1, $2, $3) RETURNING id_orden',
            values: [rut, id_direccion, precio_total]
        };
        const resOrden = await client.query(queryOrden);
        const id_orden = resOrden.rows[0].id_orden;

        // 3. Insertar Despacho
        const queryDespacho = {
            text: 'INSERT INTO despachos (id_orden, id_direccion) VALUES ($1, $2)',
            values: [id_orden, id_direccion]
        };
        await client.query(queryDespacho);

        // 4. Recorrer ítems, validar stock y restar existencias
        for (const item of items) {
            const { id_producto, cantidad_producto } = item;

            // Obtener stock actual con bloqueo de fila para evitar condiciones de carrera (Race Condition)
            const queryStock = {
                text: 'SELECT nombre, existencias FROM productos WHERE id_producto = $1 FOR UPDATE',
                values: [id_producto]
            };
            const resStock = await client.query(queryStock);
            
            if (resStock.rows.length === 0) {
                throw new Error(`El producto con ID ${id_producto} no existe.`);
            }

            const producto = resStock.rows[0];
            const stockRestante = producto.existencias - cantidad_producto;

            // Validación estricta: Si el stock queda negativo se gatilla el ROLLBACK involuntario
            if (stockRestante < 0) {
                throw new Error(`Stock insuficiente para el producto "${producto.nombre}". Stock actual: ${producto.existencias}, solicitado: ${cantidad_producto}.`);
            }

            // Actualizar existencias
            const queryUpdateStock = {
                text: 'UPDATE productos SET existencias = $1 WHERE id_producto = $2',
                values: [stockRestante, id_producto]
            };
            await client.query(queryUpdateStock);

            // Insertar fila en lista_productos
            const queryLista = {
                text: 'INSERT INTO lista_productos (id_orden, id_producto, cantidad_producto) VALUES ($1, $2, $3)',
                values: [id_orden, id_producto, cantidad_producto]
            };
            await client.query(queryLista);
        }

        // 5. Confirmar transacción si todo es correcto
        await client.query('COMMIT');
        res.status(201).json({ ok: true, mensaje: 'Orden creada de forma exitosa.', id_orden });

    } catch (error) {
        // 6. Abortar transacción ante fallas de stock o base de datos
        await client.query('ROLLBACK');
        res.status(409).json({ ok: false, mensaje: error.message });
    } finally {
        client.release();
    }
});

app.listen(PORT, () => {
    console.log(`Servidor backend corriendo en http://localhost:${PORT}`);
});
