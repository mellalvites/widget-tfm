// Imports

import "./widget.css";
import { React, type AllWidgetProps } from "jimu-core";
import type { IMConfig } from "../config";
import { type JimuMapView, JimuMapViewComponent } from "jimu-arcgis";
import { execute as executeDistance } from "@arcgis/core/geometry/operators/distanceOperator.js";
import { execute as executeBuffer } from "@arcgis/core/geometry/operators/bufferOperator.js";
import { useEffect, useState, useRef } from "react";
import { Button } from "jimu-ui";
import SceneLayer from "esri/layers/SceneLayer";
import {
  load,
  execute,
} from "@arcgis/core/geometry/operators/projectOperator.js";
import SpatialReference from "@arcgis/core/geometry/SpatialReference.js";

// Tipos

interface Inmueble {
  objectid: number;
  price: number;
  size: number;
  operation: "rent" | "sale";
  url: string;
  thumbnail: string;
  propertyType: string;
  floor: string;
  rooms: string;
  bathrooms: string;
  address: string;
  geometry: any;
  propertyCode: number;
  description: string;
}

const CAPAS_SERVICIOS = [
  { titulo: "Hospitales Toledo", icono: "🏥", campo: "NOMBRE" },
  { titulo: "Centros de Salud Toledo", icono: "💊", campo: "NOM_CEN" },
  { titulo: "Centros Educativos Toledo", icono: "🏫", campo: "Denominaci" },
  {
    titulo: "Instalaciones deportiva Toledo",
    icono: "⚽",
    campo: "NOM_OFICIAL",
  },
  { titulo: "Oficinas Bancarias Toledo", icono: "🏦", campo: "ENTIDAD" },
  { titulo: "Centros de Mayores Toledo", icono: "🧓", campo: "NOMBRE" },
  { titulo: "OSM Transporte Toledo", icono: "🚌", campo: "name" },
  {
    titulo: "OSM POIs Toledo",
    icono: "📍",
    campo: "name",
    where: "amenity <> 'bank'",
  },
];

const ORDEN_MESES: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};

const RADIO_METROS = 800;

interface ServicioProximo {
  categoria: string;
  icono: string;
  nombre: string;
  distanciaM: number;
}
interface PrecioMes {
  mes: string;
  precio: number;
}

const DetallePanel = ({
  inmueble,
  todosInmuebles,
  jmv,
  sceneLayerRef,
  onClose,
  onZoom,
}: {
  inmueble: Inmueble;
  todosInmuebles: Inmueble[];
  jmv: JimuMapView;
  sceneLayerRef: React.RefObject<SceneLayer | null>;
  onClose: () => void;
  onZoom: () => void;
}) => {
  const [servicios, setServicios] = useState<ServicioProximo[]>([]);
  const [historial, setHistorial] = useState<PrecioMes[]>([]);
  const [loadingServicios, setLoadingServicios] = useState(true);
  const [loadingHistorial, setLoadingHistorial] = useState(true);

  const pxm2 =
    inmueble.size > 0 ? Math.round(inmueble.price / inmueble.size) : 0;

  const mediaZona = (() => {
    const otros = todosInmuebles.filter(
      (i) =>
        i.operation === inmueble.operation && i.objectid !== inmueble.objectid,
    );
    if (otros.length === 0) return 0;
    return Math.round(
      otros.reduce((acc, i) => acc + (i.size > 0 ? i.price / i.size : 0), 0) /
        otros.length,
    );
  })();

  // Query historial — todos los meses del mismo propertyCode
  useEffect(() => {
    if (!sceneLayerRef.current || !inmueble.propertyCode) {
      setLoadingHistorial(false);
      return;
    }
    console.log(
      "Capas en el mapa:",
      jmv.view.map.allLayers.map((l) => l.title).toArray(),
    );
    const fetch = async () => {
      try {
        const q = sceneLayerRef.current.createQuery();
        q.where = `propertyCode = ${inmueble.propertyCode}`;
        q.outFields = ["price", "MES"];
        q.returnGeometry = false;
        const res = await sceneLayerRef.current.queryFeatures(q);
        const datos: PrecioMes[] = res.features
          .map((f) => ({
            mes: f.attributes.MES as string,
            precio: f.attributes.price as number,
          }))

          .filter((d) => d.mes && d.precio)
          // método para no duplicar valores en un array
          .filter(
            (d, index, self) =>
              index === self.findIndex((t) => t.mes === d.mes),
          )
          .sort(
            (a, b) => (ORDEN_MESES[a.mes] ?? 99) - (ORDEN_MESES[b.mes] ?? 99),
          );
        setHistorial(datos);
      } catch (e) {
        console.warn("Error historial:", e);
      } finally {
        setLoadingHistorial(false);
      }
    };
    fetch();
  }, [inmueble.objectid]);

  // use effect de servicios. Query proximidad a servicios
  useEffect(() => {
    if (!jmv || !inmueble.geometry) {
      setLoadingServicios(false);
      return;
    }
    const fetch = async () => {
      try {
        const encontrados: ServicioProximo[] = [];
        const todasGeometrias: any[] = [];

        const SR_METROS = new SpatialReference({ wkid: 3857 });

        await load();
        const geometriaInmuebleProyectada = execute(
          inmueble.geometry,
          SR_METROS,
        );
        const buffer = executeBuffer(
          geometriaInmuebleProyectada,
          RADIO_METROS,
          "meters",
        );

        await Promise.all(
          CAPAS_SERVICIOS.map(async (def) => {
            const capa = jmv.view.map.allLayers.find(
              (l) => l.title === def.titulo,
            ) as any;
            console.log(`Capa encontrada: ${def.titulo}`, !!capa);
            if (!capa) return;
            try {
              const q = capa.createQuery();
              q.geometry = buffer;
              q.spatialRelationship = "intersects";
              q.outFields = [def.campo];
              q.returnGeometry = true;
              q.num = 5;
              q.where = def.where ?? "1=1";
              const res = await capa.queryFeatures(q);
              console.log(`Resultados ${def.titulo}:`, res.features.length);
              console.log(`SR buffer:`, buffer.spatialReference);
              console.log(
                `SR capa:`,
                res.features[0]?.geometry?.spatialReference,
              );
              for (const f of res.features) {
                const geomProyectada = execute(f.geometry, SR_METROS);
                console.log("procesando feature:", f.attributes[def.campo]);
                const dist = executeDistance(
                  geometriaInmuebleProyectada,
                  geomProyectada,
                  {
                    unit: "meters",
                  },
                );
                console.log("distancia calculada:", dist);
                encontrados.push({
                  categoria: def.titulo
                    .replace(" Toledo", "")
                    .replace("OSM ", ""),
                  icono: def.icono,
                  nombre: f.attributes[def.campo] ?? "—",
                  distanciaM: Math.round(dist),
                });
                todasGeometrias.push(f.geometry);
              }
            } catch (e) {
              console.warn(`Error en ${def.titulo}:`, e);
            }
          }),
        );
        console.log("encontrados antes de ordenar:", encontrados.length);
        console.log("todasGeometrias:", todasGeometrias.length);
        const ordenados = encontrados
          .map((s, i) => ({ servicio: s, geom: todasGeometrias[i] }))
          .sort((a, b) => a.servicio.distanciaM - b.servicio.distanciaM);
        console.log("ordenados:", ordenados.length);
        console.log(
          "distancias:",
          encontrados.map((s) => s.distanciaM),
        );

        // Separa de nuevo tras ordenar para mantener sincronía
        const serviciosOrdenados = ordenados.map((x) => x.servicio);
        const geometriasOrdenadas = ordenados.map((x) => x.geom);
        console.log("serviciosOrdenados:", serviciosOrdenados.length);
        setServicios(serviciosOrdenados);
      } catch (e) {
        console.warn("Error servicios:", e);
      } finally {
        setLoadingServicios(false);
      }
    };
    fetch();
  }, [inmueble.objectid]);

  const maxHistorial = Math.max(...historial.map((h) => h.precio), 1);
  const maxComparativa = Math.max(pxm2, mediaZona, 1);

  return (
    <div className="detalle-panel">
      <div className="detalle-header">
        <button className="btn-volver" onClick={onClose}>
          ← Volver
        </button>
        <span className="detalle-tipo">
          {inmueble.propertyType} ·{" "}
          {inmueble.operation === "rent" ? "Alquiler" : "Compra"}
        </span>
      </div>

      <div className="detalle-foto">
        {inmueble.thumbnail ? (
          <img src={inmueble.thumbnail} alt="foto" />
        ) : (
          <div className="detalle-foto-placeholder">🏠</div>
        )}
      </div>

      <div className="detalle-precio-bloque">
        <div className="detalle-precio">
          {inmueble.price.toLocaleString("es-ES")} €
          {inmueble.operation === "rent" ? "/mes" : ""}
        </div>
        {pxm2 > 0 && (
          <div className="detalle-pxm2">
            {pxm2.toLocaleString("es-ES")} €/m²
          </div>
        )}
        <div className="detalle-address">
          {inmueble.address.charAt(0).toUpperCase() + inmueble.address.slice(1)}
        </div>
      </div>

      <div className="detalle-kpis">
        {[
          {
            label: "Superficie",
            val: inmueble.size ? `${inmueble.size} m²` : "—",
          },
          { label: "Habitaciones", val: inmueble.rooms ?? "—" },
          { label: "Baños", val: inmueble.bathrooms ?? "—" },
          { label: "Planta", val: inmueble.floor ? `${inmueble.floor}º` : "—" },
        ].map((k) => (
          <div className="kpi-item" key={k.label}>
            <div className="kpi-label">{k.label}</div>
            <div className="kpi-val">{k.val}</div>
          </div>
        ))}
      </div>

      {/* Gráfica temporal */}
      <div className="grafica-bloque">
        <div className="grafica-titulo">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
          </svg>{" "}
          Evolución del precio
        </div>
        {loadingHistorial ? (
          <div className="grafica-loading">
            <div className="spinner-sm" />
          </div>
        ) : historial.length < 2 ? (
          <div className="grafica-empty">Sin datos históricos suficientes</div>
        ) : (
          <div className="grafica-barras">
            {historial.map((h) => (
              <div key={h.mes} className="barra-wrap">
                <div className="barra-valor">
                  {(h.precio / 1000).toFixed(0)}k
                </div>
                <div className="barra-contenedor">
                  <div
                    className="barra-fill barra-temporal"
                    style={{ height: `${(h.precio / maxHistorial) * 100}%` }}
                  />
                </div>
                <div className="barra-label">{h.mes.slice(0, 3)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Comparativa €/m² */}
      {mediaZona > 0 && (
        <div className="grafica-bloque">
          <div className="grafica-titulo">
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg">
              <rect x="1" y="10" width="3" height="5" rx="0.5" fill="#C0185A" />
              <rect
                x="6"
                y="6"
                width="3"
                height="9"
                rx="0.5"
                fill="#C0185A"
                opacity="0.6"
              />
              <rect
                x="11"
                y="3"
                width="3"
                height="12"
                rx="0.5"
                fill="#C0185A"
                opacity="0.35"
              />
              <line
                x1="1"
                y1="1.5"
                x2="15"
                y2="1.5"
                stroke="#C0185A"
                stroke-width="1.2"
                stroke-dasharray="2 1.5"
              />
            </svg>{" "}
            €/m² vs media de zona
          </div>
          <div className="comparativa-barras">
            {[
              {
                label: "Este inmueble",
                val: pxm2,
                color: "var(--color-borde",
              },
              {
                label: "Media zona",
                val: mediaZona,
                color: "var(--color-neutro)",
              },
            ].map((b) => (
              <div key={b.label} className="comp-fila">
                <div className="comp-label">{b.label}</div>
                <div className="comp-barra-wrap">
                  <div
                    className="comp-barra-fill"
                    style={{
                      width: `${(b.val / maxComparativa) * 100}%`,
                      background: b.color,
                    }}
                  />
                </div>
                <div className="comp-valor">
                  {b.val.toLocaleString("es-ES")} €
                </div>
              </div>
            ))}
          </div>
          <div
            className={`comparativa-badge ${pxm2 <= mediaZona ? "badge-bueno" : "badge-malo"}`}>
            {pxm2 <= mediaZona
              ? `▼ ${((1 - pxm2 / mediaZona) * 100).toFixed(1)}% por debajo de la media`
              : `▲ ${((pxm2 / mediaZona - 1) * 100).toFixed(1)}% por encima de la media`}
          </div>
        </div>
      )}

      {/* Proximidad a servicios */}
      <div className="grafica-bloque">
        <div className="grafica-titulo">
          <svg
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            xmlns="http://www.w3.org/2000/svg">
            <path
              d="M7 1C4.239 1 2 3.239 2 6c0 3.5 5 8 5 8s5-4.5 5-8c0-2.761-2.239-5-5-5z"
              fill="#C0185A"
              opacity="0.25"
              stroke="#C0185A"
              stroke-width="1.2"
            />
            <circle cx="7" cy="6" r="1.8" fill="#C0185A" />
          </svg>{" "}
          Servicios próximos
          <span className="radio-badge">r = {RADIO_METROS}m</span>
        </div>
        {loadingServicios ? (
          <div className="grafica-loading">
            <div className="spinner-sm" />
          </div>
        ) : servicios.length === 0 ? (
          <div className="grafica-empty">Sin servicios en {RADIO_METROS}m</div>
        ) : (
          <div className="servicios-lista">
            {servicios.slice(0, 12).map((s, i) => (
              <div key={i} className="servicio-fila">
                <span className="servicio-icono">{s.icono}</span>
                <div className="servicio-info">
                  <div className="servicio-nombre">{s.nombre}</div>
                  <div className="servicio-cat">{s.categoria}</div>
                </div>
                <div
                  className={`servicio-dist ${
                    s.distanciaM < 300
                      ? "dist-cerca"
                      : s.distanciaM < 600
                        ? "dist-medio"
                        : "dist-lejos"
                  }`}>
                  {s.distanciaM < 1000
                    ? `${s.distanciaM}m`
                    : `${(s.distanciaM / 1000).toFixed(1)}km`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="detalle-acciones">
        <button className="btn-accion btn-primario" onClick={onZoom}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2">
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
            <circle cx="12" cy="10" r="3"></circle>
          </svg>{" "}
          Centrar en mapa
        </button>
        {inmueble.url && (
          <a
            className="btn-accion btn-secundario"
            href={inmueble.url}
            target="_blank"
            rel="noopener noreferrer">
            🔗 Ver anuncio
          </a>
        )}
      </div>
    </div>
  );
};

const Widget = (props: AllWidgetProps<IMConfig>) => {
  const [jmv, setJmv] = useState<JimuMapView>(null);
  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [tab, setTab] = useState<"rent" | "sale">("rent");
  const [cargando, setCargando] = useState(false);
  const debounceRef = useRef<any>(null);
  const tabRef = useRef<"rent" | "sale">("rent");
  const sceneLayerRef = useRef<SceneLayer | null>(null);
  const highlightRef = useRef<any>(null);
  const currentHighlightOp = useRef<{ cancelled: boolean }>({
    cancelled: false,
  });
  const [selectedInmueble, setSelectedInmueble] = useState<Inmueble | null>(
    null,
  );
  const [showDetalle, setShowDetalle] = useState(false);
  useEffect(() => {
    tabRef.current = tab;
    if (jmv) consultarInmuebles(jmv, tab);
  }, [tab, jmv]);
  const showDetalleRef = useRef(false);

  function activeViewChangeHandler(eventoVistaMapa: JimuMapView) {
    setJmv(eventoVistaMapa);

    // Busca el SceneLayer una sola vez
    if (!sceneLayerRef.current) {
      const sceneLayer = eventoVistaMapa.view.map.allLayers.find(
        (lyr) => lyr.title === "Building_LOD2",
      ) as SceneLayer;

      if (sceneLayer) {
        sceneLayerRef.current = sceneLayer;

        // Popup template sobre el SceneLayer
        sceneLayer.popupTemplate = {
          title: "{address}",
          content: [
            {
              type: "media",
              mediaInfos: [
                { type: "image", value: { sourceURL: "{thumbnail}" } },
              ],
            },
            {
              type: "fields",
              fieldInfos: [
                {
                  fieldName: "price",
                  label: "Precio (€)",
                  format: { digitSeparator: true },
                },
                { fieldName: "size", label: "Superficie (m²)" },
                { fieldName: "rooms", label: "Habitaciones" },
                { fieldName: "bathrooms", label: "Baños" },
                { fieldName: "floor", label: "Planta" },
                { fieldName: "description", label: "Descripción" },
              ],
            },
          ],
          actions: [
            { id: "ver-anuncio", title: "🔗 Ver anuncio", type: "button" },
          ],
        } as any;
      }
    }

    eventoVistaMapa.view.watch("stationary", (isStationary) => {
      if (isStationary) {
        clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => {
          consultarInmuebles(eventoVistaMapa, tabRef.current);
        }, 1500);
      }
    });
  }

  async function consultarInmuebles(
    eventoVistaMapa: JimuMapView,
    tab: "rent" | "sale",
  ) {
    if (!eventoVistaMapa.view.extent) return;

    const sceneLayer = sceneLayerRef.current;
    if (!sceneLayer) return;

    setCargando(true);

    const query = sceneLayer.createQuery();
    query.geometry = eventoVistaMapa.view.extent;
    query.spatialRelationship = "intersects";
    query.outFields = [
      "OBJECTID",
      "price",
      "size",
      "operation",
      "url",
      "thumbnail",
      "propertyType",
      "floor",
      "rooms",
      "bathrooms",
      "address",
      "propertyCode",
      "description",
    ];
    query.where = `operation = '${tab}' AND MES = 'marzo'`;
    query.returnGeometry = true;

    try {
      const resultado = await sceneLayer.queryFeatures(query);
      const visto = new Set<string>();
      const lista: Inmueble[] = resultado.features
        .filter((f) => {
          const a = f.attributes;
          const clave = `${a.address}|${a.price}|${a.size}|${a.rooms}|${a.bathrooms}|${a.floor}|${a.thumbnail}`;
          if (visto.has(clave)) return false;
          visto.add(clave);
          return true;
        })
        .map((f) => ({
          objectid: f.attributes.OBJECTID,
          price: f.attributes.price,
          size: f.attributes.size,
          operation: f.attributes.operation,
          url: f.attributes.url,
          thumbnail: f.attributes.thumbnail,
          propertyType: f.attributes.propertyType,
          propertyCode: f.attributes.propertyCode,
          description: f.attributes.description,
          floor: f.attributes.floor,
          rooms: f.attributes.rooms,
          bathrooms: f.attributes.bathrooms,
          address: f.attributes.address,
          geometry: f.geometry,
        }));
      setInmuebles(lista);
    } catch (error) {
      console.error("Error consultando SceneLayer", error);
    } finally {
      setCargando(false);
    }
  }

  async function onCardMouseEnter(inmueble: Inmueble) {
    if (!jmv || !sceneLayerRef.current) return;

    currentHighlightOp.current.cancelled = true;
    highlightRef.current?.remove();
    highlightRef.current = null;

    const op = { cancelled: false };
    currentHighlightOp.current = op;

    const sceneLayerView = await jmv.view.whenLayerView(sceneLayerRef.current);
    if (op.cancelled) return;

    // Query por propertyCode para obtener solo los OBJECTIDs con datos reales
    const q = sceneLayerRef.current.createQuery();
    q.where = `propertyCode = ${inmueble.propertyCode} AND MES = 'marzo'`;
    q.outFields = ["OBJECTID"];
    q.returnGeometry = false;

    const result = await sceneLayerRef.current.queryFeatures(q);
    if (op.cancelled || result.features.length === 0) return;

    const ids = result.features.map((f) => f.attributes.OBJECTID);
    highlightRef.current = sceneLayerView.highlight(ids);
  }

  function onCardMouseLeave() {
    // si hay un inmueble clickado no se elimina el highlight
    if (showDetalleRef.current) return;

    currentHighlightOp.current.cancelled = true;
    highlightRef.current?.remove();
    highlightRef.current = null;
  }

  async function onCardClick(inmueble: Inmueble) {
    setShowDetalle(true);
    showDetalleRef.current = true;
    if (!jmv || !sceneLayerRef.current) return;

    await jmv.view.goTo(
      { target: inmueble.geometry, zoom: 17, tilt: 60, heading: 0 },
      { duration: 1500, easing: "ease-in-out" },
    );

    setSelectedInmueble(inmueble);
    setShowDetalle(true);
  }

  function onCloseDetalle() {
    setShowDetalle(false);
    showDetalleRef.current = false;
    highlightRef.current?.remove();
    highlightRef.current = null;
    setTimeout(() => setSelectedInmueble(null), 320);
  }

  const inmueblesFiltrados = inmuebles.filter((i) => i.operation === tab);

  return (
    <div className="analisis-inmobiliario">
      {/* Vista lista  */}
      <div
        className={`vista-lista ${showDetalle ? "vista-oculta" : "vista-visible"}`}>
        <div id="tabs">
          <menu>
            <Button
              className={tab === "rent" ? "active" : ""}
              onClick={() => setTab("rent")}>
              Alquiler
            </Button>
            <Button
              className={tab === "sale" ? "active" : ""}
              onClick={() => setTab("sale")}>
              Compra
            </Button>
          </menu>
        </div>

        <div id="lista-contenido">
          {cargando && <p className="nocard-text">Cargando inmuebles...</p>}
          {!cargando && inmueblesFiltrados.length === 0 && (
            <p className="nocard-text">No hay inmuebles en esta zona</p>
          )}
          {!cargando &&
            inmueblesFiltrados.map((inmueble) => (
              <div
                key={inmueble.objectid}
                className="inmueble-card"
                onClick={() => onCardClick(inmueble)}
                onMouseEnter={() => onCardMouseEnter(inmueble)}
                onMouseLeave={onCardMouseLeave}
                style={{ cursor: "pointer" }}>
                <div id="precio-tamano">
                  <p id="precio">{inmueble.price} €</p>
                  <p id="tamano">{inmueble.size} m²</p>
                </div>
                <div id="datos-inmueble">
                  <div id="datos-1">
                    <p>
                      {inmueble.address.charAt(0).toUpperCase() +
                        inmueble.address.slice(1)}
                    </p>
                    <p>Habitaciones: {inmueble.rooms}</p>
                  </div>
                  <div id="datos-2">
                    <p>Baños: {inmueble.bathrooms}</p>
                    <p>Piso: {inmueble.floor + "º"}</p>
                  </div>
                </div>
                <div>
                  <img
                    src={inmueble.thumbnail}
                    width="50"
                    height="50"
                    alt="foto inmueble"
                  />
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Vista Panel Detalle */}
      <div
        className={`vista-detalle ${showDetalle ? "detalle-visible" : "detalle-oculto"}`}>
        {selectedInmueble && (
          <DetallePanel
            inmueble={selectedInmueble}
            todosInmuebles={inmuebles}
            jmv={jmv}
            sceneLayerRef={sceneLayerRef}
            onClose={onCloseDetalle}
            onZoom={() =>
              jmv?.view.goTo(
                {
                  target: selectedInmueble.geometry,
                  zoom: 20,
                  tilt: 60,
                  heading: 0,
                },
                { duration: 1000, easing: "ease-in-out" },
              )
            }
          />
        )}
      </div>

      {props.useMapWidgetIds && props.useMapWidgetIds.length === 1 && (
        <JimuMapViewComponent
          useMapWidgetId={props.useMapWidgetIds[0]}
          onActiveViewChange={activeViewChangeHandler}
        />
      )}
    </div>
  );
};
export default Widget;
