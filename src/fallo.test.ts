import { expect, it } from 'vitest'

// A propósito: comprueba que una prueba que falla impide publicar. Se deshace en el commit siguiente.
it('fallo a propósito', () => expect(1).toBe(2))
