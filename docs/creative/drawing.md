# App de desenho e graffiti: features, estudo e investigação (Fase 0)

> **Estado:** Fase 0, planejamento de features e lista de investigações (2026-11-25). Nenhum código de produto. Aguarda as decisões do dono (seção 9) antes do estudo técnico (Fase 1) e da implementação.
> **Nome de trabalho:** **Muro** (`muro`, `org.selfstream.muro`, esquema `muro://`). Alternativas na Q1.
> **Documentos irmãos:** [`daw.md`](daw.md) e [`audio-engine.md`](audio-engine.md) (mesmo modelo: núcleo em Rust compartilhado e shells nativos), [`sound-library.md`](sound-library.md) (o Acervo é o modelo para a biblioteca de pincéis, texturas e paletas).

## 0. Resumo executivo

1. **Posicionamento:** pintura raster de nível Procreate **com um modo graffiti de verdade**: lata de spray simulada (distância, cap, pressão da lata, escorrido), muros com relevo, construção de letras (esqueleto, contorno, 3D, brilho) e passagem para o muro real (grade, projeção, estêncil, quantidade de latas). Nenhum concorrente junta essas duas coisas.
2. **Vetor de verdade, não só exportação:** camadas híbridas. As camadas raster usam blocos na GPU; as camadas vetoriais guardam o traço como linha central com pressão, para editar, mudar de pincel e apagar por interseção. Há vetorização de raster para SVG, contorno automático (offset) e exportação para plotter e máquina de corte.
3. **Plataformas:** **iPad + Apple Pencil primeiro** (hover, squeeze, barrel roll, haptics no Pencil Pro), **Mac e Windows com Wacom/Huion/XP-Pen em seguida**, Linux (Wayland) depois e Android (S Pen) por último. Os motivos ficam na seção 4.
4. **Motor compartilhado em Rust + wgpu** (pincéis, documento, blocos, desfazer, render) com shells nativos. Segue a estratégia do Sarau: um núcleo e várias plataformas, sem dependência copyleft de terceiros nas lojas.
5. **Sem IA generativa** (é a posição do Procreate, e a cena do graffiti e da ilustração rejeita esse tipo de IA). Ficam só as ferramentas de **assistência local**: vetorizar, separar camadas de estêncil, achar a perspectiva do muro na foto, recortar referências. A decisão final é do dono (Q5).
6. **Integração com a suite:** servidor leve no homelab (Go ou Rust) para sincronizar projetos e guardar a biblioteca de pincéis e texturas, com fotos de referência e peças prontas no **Revela Photos** e arquivos no **Baú Drive**. Faixa de portas proposta: `8570–8572`, ainda não reservada (seção 6).

## 1. Referências de mercado (o que copiar de cada uma)

Estado conferido por cima em nov/2026; confirmar cada item na Fase 1 antes de usar como argumento.

| App | Plataforma | O que copiar |
|---|---|---|
| **Procreate 5.4.x** | iPad | Fluidez e gestos (dois dedos desfaz, três refaz, beliscar para encaixar), QuickShape, StreamLine, guias de desenho, Animation Assist, timelapse automático, motor de pincel forma + grão, nova biblioteca de pincéis (5.4.5), conta-gotas só da camada ativa (5.4.12), formato `.brushset` |
| **Clip Studio Paint 5.x** | Todas | **Camadas vetoriais** (borracha que apaga até a interseção, ajuste de espessura depois do traço), réguas de perspectiva, preenchimento que fecha falhas, ferramentas de quadrinho |
| **Krita 5.3 / 6.0** (mar/2026) | Desktop | Motor de pincel profundo, estabilizadores, assistentes de perspectiva, Wrap Around, cor HDR e Wayland (6.0), formato aberto `.kra`/ORA |
| **Adobe Fresco** | iPad/Win | Pincéis vivos (aquarela e óleo com mistura), camadas vetoriais simples |
| **Rebelle** | Desktop | Simulação de tinta molhada e escorrido físico (referência para o *drip* do spray) |
| **Infinite Painter / Ibis Paint** | Android/iOS | Ferramentas de perspectiva e simetria fáceis no toque, ótimo desempenho no Android |
| **Concepts / Linearity Curve** | iPad/Mac | Canvas infinito vetorial, traço editável, exportação SVG limpa |
| **Affinity (Canva)** | Mac/Win/iPad | Persona vetor + pixel no mesmo documento (modelo de camadas híbridas); verificar o estado atual da linha gratuita |
| **Apps de graffiti** (Graffiti Creator, apps de blackbook, simuladores AR de spray) | Móvel | Pouco profundos. O espaço está **vazio** para uma ferramenta séria, e é aí que o Muro se diferencia |

## 2. Catálogo de features

Prioridade: **P0** = MVP · **P1** = logo após o MVP · **P2** = fases seguintes · **P3** = pesquisa ou desejável.

### 2.1 Canvas, desempenho e documento

| Feature | Prio | Notas |
|---|---|---|
| Canvas em blocos na GPU (ex.: 256×256), cor de 8 e 16 bits por canal | P0 | Permite telas grandes sem estourar a memória do iPad |
| Telas grandes e canvas infinito (modo mural) com tamanho físico em metros e DPI | P1 | Um mural de 10 m precisa de blocos esparsos e níveis de detalhe |
| Desfazer/refazer ilimitado com deltas por bloco e histórico navegável | P0 | |
| Zoom, rotação, espelhar a vista, encaixar na tela por gesto | P0 | |
| Latência mínima: toques previstos e coalescidos, apresentação direta | P0 | Meta: menos de 9 ms do toque à tela no iPad 120 Hz (medir) |
| Timelapse automático e exportação em vídeo | P1 | Muito usado para divulgar peças |
| Versões de projeto (snapshots) | P1 | |
| Espaço de cor sRGB/Display P3 e perfil CMYK para impressão | P1/P2 | |

### 2.2 Camadas

| Feature | Prio | Notas |
|---|---|---|
| Camadas raster, grupos, opacidade, modos de mesclagem (~25) | P0 | |
| Bloqueio de alfa, máscara de recorte, máscara de camada | P0 | Essencial para preencher letras |
| **Camadas vetoriais** (traço editável, borracha por interseção, trocar pincel e espessura depois) | P1 | Diferencial em relação ao Procreate |
| Camadas de ajuste não destrutivas (matiz/saturação, curvas, mapa de gradiente) | P1 | |
| Camadas de textura/material (muro) com relevo que afeta a tinta | P1 | Ver 2.5 |
| Camada de referência (fill por referência de outra camada) | P0 | |
| Camadas de texto (fontes e texto em curva) | P2 | |

### 2.3 Pincéis e pintura

| Feature | Prio | Notas |
|---|---|---|
| Motor de pincel forma + grão, espaçamento, jitter, dinâmica por pressão, inclinação, velocidade e rotação | P0 | |
| Estúdio de pincéis (editar, duplicar, testar ao vivo) | P1 | |
| Estabilização (StreamLine, cordão puxado, média móvel) | P0 | Importante para *handstyle* e contorno |
| Importar `.brushset`/`.brush` (Procreate) e `.abr` (Photoshop) | P1 | Investigar os formatos (seção 8) |
| Mistura de cor realista (pigmento, não RGB) | P2 | `spectral.js`/Kubelka-Munk (MIT). **Mixbox é CC BY-NC e fica fora** |
| Tinta molhada (aquarela, óleo) | P3 | |
| Borrar, liquify, clonar | P1 | |
| Conta-gotas (só a camada ativa ou todas), harmonias de cor, histórico, paletas | P0 | |
| Preenchimento com tolerância e fechamento de falhas | P0 | |
| Seleções (laço, retângulo, mágica, por cor) e transformar (livre, distorcer, warp, malha) | P0 | |

### 2.4 Assistentes de desenho

| Feature | Prio | Notas |
|---|---|---|
| QuickShape (segurar para virar linha, elipse ou arco perfeito) | P0 | |
| Guias de perspectiva de 1, 2 e 3 pontos com encaixe, isométrica e curvilínea | P0 | Base para letras 3D |
| Simetria (espelho, radial, quadrantes) | P0 | |
| Grade e réguas (inclusive curvas) | P0 | |
| Janela de referência flutuante (foto, outra peça, quadro de referências) | P0 | |
| Onion skin e animação quadro a quadro (GIF/MP4) | P2 | Letras animadas para redes sociais |

### 2.5 Modo graffiti (diferencial)

| Feature | Prio | Notas |
|---|---|---|
| **Lata de spray simulada:** cone pela **distância** (hover do Pencil Pro ou pressão), **caps** (skinny, fat, NY fat, calligraphy, soft), overspray, névoa, pressão da lata caindo com o uso | P0 | Coração do app. Na Wacom usa pressão e inclinação; o hover depende do aparelho |
| **Escorrido (drips):** acúmulo de tinta por pixel e escorrimento físico com gravidade e direção | P1 | Simulação na GPU; liga e desliga por pincel |
| **Muros e superfícies:** tijolo, concreto, reboco, metal de trem, papel de blackbook, compensado, com relevo que muda a deposição da tinta | P1 | Biblioteca no servidor; foto própria vira textura (P2) |
| **Muro real por foto:** fotografar o muro, corrigir a perspectiva (homografia), pintar por cima em escala e ver de novo na foto original | P1 | Mockup de encomenda/mural |
| **AR no muro** (ARKit/LiDAR): ver a peça no lugar e no tamanho real | P2 | |
| **Construção de letras:** esqueleto (traço único) → **contorno automático** (offset vetorial com espessura variável) → preenchimento → **3D/bloco** com direção e profundidade → sombra → brilho (highlights) → contorno externo → fundo | P1 | Cada etapa numa camada própria, editável. Esse fluxo de blackbook é o ponto central do modo graffiti |
| Biblioteca de elementos (setas, estrelas, bolhas, brilhos, conexões) como vetor | P1 | |
| **Treino de tag/handstyle:** gravar traços, repetir com fantasma, comparar ritmo e consistência | P2 | |
| **Paletas de latas:** cartelas importáveis (ASE, `.swatches`, GPL) e paleta "o que tenho em casa" | P1 | Cartelas de marcas (Montana, MTN 94, Molotow, Loop) são dados comerciais; verificar licença antes de embutir |
| **Planejar o muro real:** área de cada cor → **estimativa de latas**, lista de compras e ordem de pintura | P2 | |
| **Estêncil:** foto → posterizar em N camadas → limpar ilhas e pontes → exportar SVG/PDF para corte (Cricut, Silhouette, laser) ou imprimir em tamanho real dividido em folhas A4/A3 | P1 | |
| **Passar para o muro:** grade (doodle grid) e grade numerada sobrepostas, modo projetor (saída em tela cheia num segundo monitor ou projetor, com keystone) | P1 | |

### 2.6 Vetorização e exportação

| Feature | Prio | Notas |
|---|---|---|
| Vetorizar raster → SVG (linha central e contorno, cores limitadas) | P1 | Investigar potrace (GPL-2+, compatível com AGPL), `vtracer` (MIT), autotrace |
| Offset, união e diferença de caminhos (para contorno, 3D e estêncil) | P1 | `kurbo`/`linesweeper` em Rust, ou Skia PathOps |
| Exportar PNG, JPEG, PSD em camadas, SVG, PDF, ORA, MP4/GIF | P0 (PNG/JPEG/PSD) · P1 (SVG/PDF/ORA) | |
| Importar PSD, ORA, `.procreate` (somente leitura) | P1/P2 | `.procreate` é um ZIP com plist arquivado e blocos; investigar |
| Formato nativo aberto e documentado | P0 | Seção 5 |

## 3. Mesas digitalizadoras e canetas

| Plataforma | API | O que dá | Prio |
|---|---|---|---|
| **iPad + Apple Pencil (Pro)** | UIKit `UITouch` (força, altitude, azimute, toques previstos e coalescidos), `UIHoverGestureRecognizer` (altura do hover), `UIPencilInteraction` (toque duplo, **squeeze**), **barrel roll**, haptics | Tudo, inclusive a distância do spray pelo hover | P0 |
| **Mac + Wacom/Huion/XP-Pen** | `NSEvent` de tablet (pressão, inclinação, rotação, pressão tangencial do aerógrafo Wacom, tipo de ponta e **borracha**) | Pressão, inclinação, rotação e borracha. Express Keys e anel chegam como teclas (mapear atalhos) | P0/P1 |
| **Windows** | **Windows Ink** (Pointer/RealTimeStylus) e **Wintab** (drivers Wacom, Huion e XP-Pen; alguns modelos funcionam melhor por ele) | Os dois são necessários, com seletor nas preferências como no Krita | P1 |
| **Linux** | Wayland `tablet-v2`, X11 XInput2 | | P2 |
| **Android** | `MotionEvent` (pressão, inclinação, `TOOL_TYPE_STYLUS/ERASER`, botões), S Pen Remote SDK (Air Actions) | | P3 |
| **Web (se houver)** | Pointer Events (pressure, tiltX/Y, twist, `getCoalescedEvents`/`getPredictedEvents`) | Latência maior; só para visualizar e editar coisas leves | P3 |

Features de caneta a planejar:
- Perfil por aparelho e por caneta (curva de pressão com editor, pressão mínima, calibração), lembrado pelo ID do aparelho.
- A borracha da caneta e o botão lateral ligam ferramentas configuráveis.
- **Aerógrafo Wacom** (roda de pressão tangencial) controla o fluxo da lata, e a caneta **Art Pen** (rotação) controla o cap calligraphy. É um ótimo argumento para o modo graffiti.
- Express Keys, Touch Ring e o Puck mapeados por atalhos do app, com perfil exportável.
- Modo canhoto e rejeição da palma.
- A crate `octotablet` (Rust, MIT, 0.1) cobre Windows Ink e Wayland, mas **não Wintab** (há a `wintab_lite` à parte) nem macOS. Decidir se a contribuição vai para ela ou se a entrada fica nos shells nativos (seção 8).

## 4. Plataforma e arquitetura (proposta para validar)

- **Núcleo `muro-core` em Rust:** documento, blocos, motor de pincel, simulação de spray e escorrido, vetores, desfazer, formato de arquivo. Render por **wgpu** (Metal, D3D12, Vulkan).
- **Shell iPad/Mac:** SwiftUI + `CAMetalLayer`, com o núcleo via FFI (UniFFI). Toda a entrada do Pencil fica em Swift, sem perda.
- **Shell Windows/Linux:** a definir na Fase 1. Opções: Rust nativo (winit + egui ou Slint) ou Tauri com o canvas em superfície nativa. A entrada de tablet precisa de Wintab e Windows Ink.
- **Servidor `muro-server` (Go ou Rust, conforme a direção da suite):** sincronização de projetos, biblioteca de pincéis, texturas e paletas, galeria, Pareamento, `/.well-known/suite-service.json`.
- **Por que não Flutter/web:** o canvas precisa de controle fino de GPU e latência e de APIs de caneta que esses frameworks expõem só em parte. Confirmar na Fase 1 com um protótipo de latência.

## 5. Formato de projeto (rascunho)

`.muro` = pacote ZIP com `document.json` (árvore de camadas, metadados, tamanho físico), blocos em PNG ou zstd por camada, `vectors/*.json` (traços com pressão), miniatura, timelapse opcional e pincéis embutidos. Documentado e versionado para ser aberto e lido por terceiros. Exportação ORA garante a saída para o Krita.

## 6. Integração com a suite

| Integração | O que faz | Prio |
|---|---|---|
| **Lobby** | Pareamento por QR e SSO | P0 (com o servidor) |
| **Servidor do Muro** (portas propostas `8570–8572`: hub, worker de vetorização/estêncil/timelapse, admin) | Sincronização de projetos entre iPad e desktop, biblioteca de pincéis, texturas e paletas | P1 |
| **Revela Photos** | Puxar fotos de muros e referências; publicar a peça pronta num álbum | P1 |
| **Baú Drive** | Exportações (PSD, SVG, PDF de estêncil) vão para uma pasta | P2 |
| **Nota Bene** | Quadro de ideias e referências ligado a um projeto | P3 |
| **Acervo** | Avaliar se a biblioteca de pincéis e texturas entra no Acervo (ativos criativos em geral) ou fica separada | Q6 |

As portas precisam ser reservadas em `docs/ports-and-routes.md` só depois da Q6.

## 7. Fases

| Fase | Conteúdo | Critério de aceite |
|---|---|---|
| **1. Estudo técnico** (sem produto) | Protótipos: latência no iPad (Pencil → Metal), motor de pincel em wgpu, spray com hover, entrada Wacom no Mac e no Windows (Ink + Wintab), vetorizar e fazer offset | Latência medida, decisão de shell desktop, plano por fase |
| **2. MVP iPad** | Canvas em blocos, camadas, pincéis P0, assistentes P0, spray com caps, PNG/JPEG/PSD | Desenhar uma peça completa só no app, sem travar, em tela de 4K |
| **3. Modo graffiti** | Escorrido, muros com relevo, construção de letras, muro por foto, estêncil, grade e projetor | Fluxo de blackbook de ponta a ponta e estêncil cortado de verdade |
| **4. Desktop + mesas** | Mac e Windows com Wacom, Huion e XP-Pen, Express Keys, servidor e sincronização | Mesmo projeto aberto no iPad e no Windows |
| **5. Vetor completo e extras** | Camadas vetoriais completas, importação de `.brushset`/`.abr`, timelapse, AR, animação | |

## 8. O que investigar depois (backlog da Fase 1)

1. **Latência:** Apple Pencil (toques previstos, `CAMetalLayer` sem bloquear) e o equivalente no Windows. Medir com câmera de 240 fps.
2. **Motor de pincel na GPU:** carimbos com instancing ou compute shader, blend em 16 bits, deltas de desfazer por bloco. Estudar o código do Krita (GPL, só como referência, sem copiar) e o MyPaint `libmypaint` (ISC).
3. **Física do spray:** modelo de deposição em cone (gaussiano pela distância e pelo ângulo), partículas para o overspray, acúmulo e escorrido (simulação de fluido 2D simples em altura). Gravar uma lata real em vídeo para calibrar.
4. **Hover e distância:** quanto de altura o Pencil Pro e as Wacom (proximidade) informam. Fallback por pressão.
5. **Wintab × Windows Ink** em Huion e XP-Pen; a situação de `octotablet`/`wintab_lite`; Express Keys sem driver.
6. **Vetorização e offset:** potrace × vtracer × autotrace em qualidade e licença; offset com espessura variável (kurbo, linesweeper, Skia).
7. **Formatos:** `.brushset`/`.brush` do Procreate, `.abr` do Photoshop, `.procreate`, PSD (crates `psd`, ou escrever um gravador próprio).
8. **Muro por foto:** detectar os 4 cantos (OpenCV ou Vision `VNDetectRectanglesRequest`), homografia e tratamento de luz para o mockup.
9. **Estêncil:** posterização (k-means em Lab), ilhas e pontes automáticas, exportar para Cricut, Silhouette e laser.
10. **Shell desktop:** Rust nativo × Tauri; acessibilidade; empacotamento nas lojas.
11. **Licenças:** cartelas de cores de marcas de spray, fontes embutidas, texturas (CC0, como Poly Haven/ambientCG).
12. **Cor:** Display P3, HDR (como o Krita 6), mistura espectral.

## 9. Perguntas e decisões para o dono

- **Q1. Nome.** Muro (proposta), Lata, Bomb, Pigmento, Traço Livre ou outro?
- **Q2. Foco.** App de desenho geral com modo graffiti forte (proposta) ou app de graffiti primeiro, com desenho geral como base?
- **Q3. Plataforma inicial.** iPad primeiro (proposta) ou desktop com Wacom primeiro? Qual mesa você usa hoje (modelo)?
- **Q4. Vetor.** Camadas vetoriais completas no estilo Clip Studio (mais trabalho) ou só os vetores do fluxo graffiti (contorno, 3D, estêncil) no início?
- **Q5. IA.** Só assistência local, sem generativa (proposta)?
- **Q6. Biblioteca.** Pincéis e texturas no Acervo compartilhado ou num servidor próprio do Muro?
- **Q7. Escopo de animação.** Fica de fora ou entra como P2?

## Fontes consultadas (nov/2026)

- Procreate 5.4: <https://procreate.com/cn/procreate/whats-new>, App Store (versões 5.4.x)
- Krita 5.3/6.0: <https://krita.org/cs/release-notes/krita-5-3-release-notes>
- Clip Studio Paint: <https://clipstudio.net/en/dl/release_note/latest/>
- octotablet: <https://docs.rs/octotablet>, wintab_lite: <https://docs.rs/wintab_lite>
