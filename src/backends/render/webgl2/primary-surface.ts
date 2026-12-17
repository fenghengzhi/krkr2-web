/** One scratch surface shared by all scaled Windows of a session. The layer
 * textures keep their original point sampling, including atlas edges. Only
 * the completed primary image is filtered on its way to the Window. */
export class PrimarySurface {
  readonly texture: WebGLTexture
  readonly framebuffer: WebGLFramebuffer
  private smooth?: boolean
  constructor(private readonly gl: WebGL2RenderingContext, readonly width: number, readonly height: number) {
    const texture = gl.createTexture()
    if (!texture) throw new Error('Could not allocate a primary image')
    this.texture = texture
    const framebuffer = gl.createFramebuffer()
    if (!framebuffer) {
      gl.deleteTexture(texture)
      throw new Error('Could not allocate a primary framebuffer')
    }
    this.framebuffer = framebuffer
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('Incomplete primary framebuffer')
    } catch (error) {
      this.dispose()
      throw error
    } finally {
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
  }

  bindImage(smooth: boolean): void {
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    if (this.smooth === smooth) return
    const filter = smooth ? gl.LINEAR : gl.NEAREST
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    this.smooth = smooth
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer)
    this.gl.deleteTexture(this.texture)
  }
}
