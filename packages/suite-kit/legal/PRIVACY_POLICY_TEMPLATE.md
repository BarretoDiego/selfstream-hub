# Política de Privacidade — <NOME DO APP>

**Última atualização:** 2026-11-24

O **<NOME DO APP>** é um aplicativo gratuito e de código aberto (GNU AGPL-3.0-or-later) projetado para conectar seus dispositivos diretamente ao servidor privado escolhido por você (como seu computador pessoal ou homelab na sua rede Tailscale ou rede local).

## Dados Coletados

- **Nenhum dado pessoal é enviado aos desenvolvedores.** O aplicativo não possui telemetria, rastreadores, anúncios nem servidores centrais operados pelo autor.
- **Armazenamento local:** credenciais de pareamento (tokens exclusivos de dispositivo), preferências e cache offline são armazenados localmente usando os mecanismos seguros do sistema operacional (Keychain / Android Keystore).
- **Tráfego de rede:** toda comunicação ocorre diretamente entre o aplicativo e o endereço HTTPS do servidor configurado pelo usuário.

## Permissões do Dispositivo

- **Câmera:** usada exclusivamente para ler o QR Code de pareamento com o seu servidor.
- **Mídia / Armazenamento / Fotos** *(quando aplicável)*: usada para sincronizar e reproduzir sua biblioteca pessoal no seu servidor.
- **Rede local / Segundo plano** *(quando aplicável)*: usada para manter a sincronização e reprodução contínua com o servidor configurado.

## Contato e Código-Fonte

Código-fonte completo e suporte: <https://github.com/BarretoDiego>
