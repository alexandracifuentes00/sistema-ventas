let carrito = [];
let listaProductosGlobal = [];

function cambiarSeccion(idSeccion) {
    document.querySelectorAll('.section').forEach(s => s.style.display = 'none');
    document.getElementById(idSeccion).style.display = 'block';
    limpiarAlertas();
    
    if (idSeccion === 'sec-productos') cargarProductos();
    if (idSeccion === 'sec-crear') inicializarFormularioCompra();
}

function mostrarAlerta(id, mensaje) {
    const box = document.getElementById(id);
    box.textContent = mensaje;
    box.style.display = 'block';
}

function limpiarAlertas() {
    document.getElementById('errorBox').style.display = 'none';
    document.getElementById('successBox').style.display = 'none';
}

// Cargar productos en la primera pantalla
async function cargarProductos() {
    try {
        const res = await fetch('/api?filtro=productos');
        const productos = await res.json();
        listaProductosGlobal = productos;

        const tbody = document.getElementById('tablaProductos');
        tbody.innerHTML = '';
        productos.forEach(p => {
            tbody.innerHTML += `<tr>
                <td>${p.id_producto}</td>
                <td>${p.nombre}</td>
                <td>$${p.precio.toLocaleString()}</td>
                <td style="font-weight:bold; color: ${p.existencias > 0 ? '#2e7d32' : '#c62828'}">${p.existencias} unidades</td>
            </tr>`;
        });
    } catch (e) {
        mostrarAlerta('errorBox', 'Error al comunicar con las bodegas.');
    }
}

// Buscar órdenes por RUT
async function buscarOrdenesCliente() {
    limpiarAlertas();
    const rut = document.getElementById('busquedaRut').value.trim();
    if(!rut) return mostrarAlerta('errorBox', 'Debe escribir el RUT del cliente.');

    try {
        const resCliente = await fetch(`/api?filtro=clientes&rut=${rut}`);
        const cliente = await resCliente.json();
        
        if(!cliente) {
            document.getElementById('listaOrdenes').innerHTML = '';
            document.getElementById('resultadoCliente').textContent = '';
            return mostrarAlerta('errorBox', 'Cliente no se encuentra registrado en el sistema.');
        }

        document.getElementById('resultadoCliente').textContent = `Historial de compras: ${cliente.nombre}`;

        const resOrdenes = await fetch(`/api?filtro=ordenes&rut=${rut}`);
        const ordenes = await resOrdenes.json();

        const contenedor = document.getElementById('listaOrdenes');
        contenedor.innerHTML = '';

        if(ordenes.length === 0) {
            contenedor.innerHTML = '<p>El cliente no posee órdenes registradas actualmente.</p>';
            return;
        }

        for(const o of ordenes) {
            const resProd = await fetch(`/api?filtro=productos&orden=${o.id_orden}`);
            const productos = await resProd.json();

            let itemsHtml = '';
            productos.forEach(p => {
                itemsHtml += `<li>${p.nombre} (x${p.cantidad_producto})</li>`;
            });

            contenedor.innerHTML += `
                <div class="order-card">
                    <div class="order-header">
                        <span>Orden N° ${o.id_orden}</span>
                        <span>Total: $${o.precio_total.toLocaleString()}</span>
                    </div>
                    <ul style="margin: 5px 0; padding-left: 20px;">${itemsHtml}</ul>
                </div>`;
        }
    } catch (e) {
        mostrarAlerta('errorBox', 'Error al buscar el historial del cliente.');
    }
}

// Inicializar selectores del formulario transaccional
async function inicializarFormularioCompra() {
    carrito = [];
    actualizarTablaCarrito();
    try {
        const resC = await fetch('/api?filtro=clientes');
        const clientes = await resC.json();
        const selectC = document.getElementById('selectCliente');
        selectC.innerHTML = '<option value="">-- Seleccione Cliente --</option>';
        clientes.forEach(c => selectC.innerHTML += `<option value="${c.rut}">${c.nombre} (${c.rut})</option>`);

        await cargarProductos();
        const selectP = document.getElementById('selectProducto');
        selectP.innerHTML = '';
        listaProductosGlobal.forEach(p => selectP.innerHTML += `<option value="${p.id_producto}">${p.nombre} ($${p.precio})</option>`);
    } catch(e){}
}

async function cargarDireccionesCliente() {
    const rut = document.getElementById('selectCliente').value;
    const selectD = document.getElementById('selectDireccion');
    selectD.innerHTML = '';
    if(!rut) return;

    const res = await fetch(`/api?filtro=direcciones&rut=${rut}`);
    const direcciones = await res.json();
    direcciones.forEach(d => selectD.innerHTML += `<option value="${d.id_direccion}">${d.direccion}</option>`);
}

function agregarItemALaLista() {
    const id_producto = parseInt(document.getElementById('selectProducto').value);
    const cantidad_producto = parseInt(document.getElementById('inputCantidad').value);
    
    if(!id_producto || cantidad_producto <= 0) return;

    const prod = listaProductosGlobal.find(p => p.id_producto === id_producto);
    const itemExistente = carrito.find(item => item.id_producto === id_producto);

    if(itemExistente) {
        itemExistente.cantidad_producto += cantidad_producto;
    } else {
        carrito.push({ id_producto, nombre: prod.nombre, precio: prod.precio, cantidad_producto });
    }
    actualizarTablaCarrito();
}

function eliminarItemCarrito(index) {
    carrito.splice(index, 1);
    actualizarTablaCarrito();
}

function actualizarTablaCarrito() {
    const tbody = document.getElementById('tablaCarrito');
    tbody.innerHTML = '';
    let total = 0;

    carrito.forEach((item, index) => {
        const subtotal = item.precio * item.cantidad_producto;
        total += subtotal;
        tbody.innerHTML += `<tr>
            <td>${item.nombre}</td>
            <td>${item.cantidad_producto}</td>
            <td>$${subtotal.toLocaleString()}</td>
            <td><button class="btn-danger" onclick="eliminarItemCarrito(${index})">Quitar</button></td>
        </tr>`;
    });
    document.getElementById('textoTotal').textContent = `$${total.toLocaleString()}`;
}

// Enviar solicitud POST para ejecutar la transacción en la BD
async function procesarOrdenCompra() {
    limpiarAlertas();
    const rut = document.getElementById('selectCliente').value;
    const id_direccion = document.getElementById('selectDireccion').value;
    
    if(!rut || !id_direccion) return mostrarAlerta('errorBox', 'Debe seleccionar un cliente y una dirección de entrega.');
    if(carrito.length === 0) return mostrarAlerta('errorBox', 'El carrito de compras está vacío.');

    let precio_total = carrito.reduce((sum, item) => sum + (item.precio * item.cantidad_producto), 0);

    const payload = {
        rut,
        id_direccion: parseInt(id_direccion),
        precio_total,
        items: carrito.map(i => ({ id_producto: i.id_producto, cantidad_producto: i.cantidad_producto }))
    };

    try {
        const res = await fetch('/orden', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const respuesta = await res.json();

        if(res.ok) {
            mostrarAlerta('successBox', `${respuesta.mensaje} N° Generado: ${respuesta.id_orden}`);
            carrito = [];
            actualizarTablaCarrito();
        } else {
            // Despliega el error capturado del ROLLBACK (ej. Stock insuficiente)
            mostrarAlerta('errorBox', `TRANSACCIÓN RECHAZADA (ROLLBACK): ${respuesta.mensaje}`);
        }
    } catch (e) {
        mostrarAlerta('errorBox', 'Error crítico en el canal de comunicación.');
    }
}

// Carga Inicial Automática
cargarProductos();
