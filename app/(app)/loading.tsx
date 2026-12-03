/**
 * Lo que se ve mientras la pantalla de al lado llega.
 *
 * Sin esto, el router de Next espera la respuesta **entera** antes de cambiar nada: medido
 * contra producción, del clic a que la pantalla cambiara pasaban entre 0.66 y 1.9 segundos con
 * la pantalla anterior quieta y sin una sola señal. El jefe de bodega lo contó como «tarda
 * segundos en cambiar», y no se equivocaba: no es que fuera lento, es que no avisaba.
 *
 * Es uno solo para toda la app y a propósito. Un esqueleto por pantalla imitaría el contenido,
 * y un esqueleto que se parece a los datos se lee como datos: en una bodega eso es peor que
 * esperar. Así que son tres bloques que no dicen nada y una línea que sí.
 *
 * La barra lateral y la de abajo no entran aquí —están en el armazón, que no se vuelve a
 * dibujar al navegar—, así que el menú sigue vivo y se puede cambiar de idea a medio camino.
 */
export default function Loading() {
  return (
    <main className="flex w-full flex-1 flex-col gap-6 p-4 pb-8 md:p-8" aria-busy="true">
      <div role="status" className="flex items-center gap-2 text-sm text-azul/60">
        <span
          aria-hidden="true"
          className="size-4 animate-spin rounded-full border-2 border-azul-08 border-t-azul"
        />
        Cargando…
      </div>

      <div aria-hidden="true" className="flex max-w-3xl flex-col gap-4">
        <div className="h-7 w-48 animate-pulse rounded-lg bg-azul-08" />
        <div className="h-24 animate-pulse rounded-2xl bg-azul-08" />
        <div className="h-24 animate-pulse rounded-2xl bg-azul-08 [animation-delay:150ms]" />
      </div>
    </main>
  )
}
