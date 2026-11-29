import { defineAsyncComponent, h, type AsyncComponentLoader, type Component } from 'vue'
import BoardSurfaceLoading from './BoardSurfaceLoading.vue'

const BoardSurfaceUnavailable = () => h(BoardSurfaceLoading, { failed: true })
BoardSurfaceUnavailable.inheritAttrs = false

export const defineBoardSurface = <T extends Component>(loader: AsyncComponentLoader<T>): T =>
  defineAsyncComponent({
    async loader() {
      try {
        return await loader()
      } catch (error) {
        // Vue reports rejected async loaders to the route boundary even with an error component.
        // Resolve this optional surface locally so the rest of the workspace remains usable.
        console.error('Could not load an optional workspace surface:', error)
        return BoardSurfaceUnavailable
      }
    },
    delay: 0,
    loadingComponent: BoardSurfaceLoading
  }) as T

export const definePreloadableBoardSurface = <T extends Component>(loader: AsyncComponentLoader<T>) => {
  let pending: ReturnType<typeof loader> | undefined
  // The mounted surface shares the original import, including any stylesheet still loading.
  const load = () => pending ??= loader()
  return {
    component: defineBoardSurface(load),
    preload: () => { void load().catch(() => undefined) }
  }
}
