// audio-app.exe: captura o som de UM aplicativo (e dos processos filhos dele), ou de todos
// menos alguns, usando o Process Loopback do Windows (Windows 10 2004 / build 19041 ou mais novo).
//
// Uso:   audio-app.exe --hwnd <janela>     ou     audio-app.exe --pid <processo>
//        audio-app.exe --fora discord.exe --fora resenha.exe    (todos os apps menos esses)
//        audio-app.exe --tecla <codigo>    (apertar para falar: "1" desceu, "0" subiu, em texto)
//        audio-app.exe --lista    (apps com som aberto: "caminho<TAB>descricao" em UTF-8)
// Saída: PCM 16-bit, estéreo, 48 kHz, intercalado, em stdout (binário).
//        Em stderr escreve "ok" quando a captura começa, ou "erro: ..." e sai.
// Termina sozinho quando quem o abriu fecha o pipe de stdout.
//
// Compilar (Prompt de Desenvolvedor x64):  cl /O2 /EHsc /W3 audio-app.cpp

#define NOMINMAX
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <audiopolicy.h>
#include <tlhelp32.h>
#include <mmsystem.h>
#if __has_include(<audioclientactivationparams.h>)
#include <audioclientactivationparams.h>
#else
// SDKs anteriores ao 10.0.20348 não trazem este cabeçalho, mas a API existe no
// Windows 10 2004+. Definições conforme a documentação da Microsoft.
typedef enum AUDIOCLIENT_ACTIVATION_TYPE {
  AUDIOCLIENT_ACTIVATION_TYPE_DEFAULT = 0,
  AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK = 1,
} AUDIOCLIENT_ACTIVATION_TYPE;
typedef enum PROCESS_LOOPBACK_MODE {
  PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE = 0,
  PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE = 1,
} PROCESS_LOOPBACK_MODE;
typedef struct AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
  DWORD TargetProcessId;
  PROCESS_LOOPBACK_MODE ProcessLoopbackMode;
} AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS;
typedef struct AUDIOCLIENT_ACTIVATION_PARAMS {
  AUDIOCLIENT_ACTIVATION_TYPE ActivationType;
  union {
    AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS ProcessLoopbackParams;
  };
} AUDIOCLIENT_ACTIVATION_PARAMS;
#define VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK L"VAD\\Process_Loopback"
#endif
#include <cstdio>
#include <cstdlib>
#include <cwchar>
#include <algorithm>
#include <cwctype>
#include <deque>
#include <map>
#include <memory>
#include <set>
#include <string>
#include <vector>

#pragma comment(lib, "mmdevapi.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "version.lib")
#pragma comment(lib, "winmm.lib")

static void falhar(const char* onde, HRESULT hr) {
  fprintf(stderr, "erro: %s (0x%08lx)\n", onde, static_cast<unsigned long>(hr));
  fflush(stderr);
  ExitProcess(1);
}

// Recebe o resultado da ativação assíncrona. Precisa ser "agile" (IAgileObject).
class Ativacao : public IActivateAudioInterfaceCompletionHandler, public IAgileObject {
  LONG refs = 1;

 public:
  HANDLE pronto = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  HRESULT resultado = E_FAIL;
  IAudioClient* cliente = nullptr;

  ULONG STDMETHODCALLTYPE AddRef() override { return InterlockedIncrement(&refs); }
  ULONG STDMETHODCALLTYPE Release() override {
    ULONG r = InterlockedDecrement(&refs);
    if (r == 0) delete this;
    return r;
  }
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
    if (riid == __uuidof(IUnknown) || riid == __uuidof(IActivateAudioInterfaceCompletionHandler)) {
      *ppv = static_cast<IActivateAudioInterfaceCompletionHandler*>(this);
    } else if (riid == __uuidof(IAgileObject)) {
      *ppv = static_cast<IAgileObject*>(this);
    } else {
      *ppv = nullptr;
      return E_NOINTERFACE;
    }
    AddRef();
    return S_OK;
  }
  HRESULT STDMETHODCALLTYPE ActivateCompleted(IActivateAudioInterfaceAsyncOperation* op) override {
    HRESULT hrAtivacao = E_FAIL;
    IUnknown* unk = nullptr;
    HRESULT hr = op->GetActivateResult(&hrAtivacao, &unk);
    if (SUCCEEDED(hr)) hr = hrAtivacao;
    if (SUCCEEDED(hr)) hr = unk->QueryInterface(IID_PPV_ARGS(&cliente));
    if (unk) unk->Release();
    resultado = hr;
    SetEvent(pronto);
    return S_OK;
  }
};

static bool escrever(HANDLE saida, const void* dados, DWORD tamanho) {
  const BYTE* p = static_cast<const BYTE*>(dados);
  while (tamanho > 0) {
    DWORD escritos = 0;
    if (!WriteFile(saida, p, tamanho, &escritos, nullptr)) return false;  // pipe fechado
    p += escritos;
    tamanho -= escritos;
  }
  return true;
}

static WAVEFORMATEX formatoPcm() {
  WAVEFORMATEX f = {};
  f.wFormatTag = WAVE_FORMAT_PCM;
  f.nChannels = 2;
  f.nSamplesPerSec = 48000;
  f.wBitsPerSample = 16;
  f.nBlockAlign = f.nChannels * f.wBitsPerSample / 8;
  f.nAvgBytesPerSec = f.nSamplesPerSec * f.nBlockAlign;
  return f;
}

// Captura do som de um processo e dos filhos dele.
struct Captura {
  IAudioClient* cliente = nullptr;
  IAudioCaptureClient* captura = nullptr;
  HANDLE evento = nullptr;

  ~Captura() {
    if (cliente) cliente->Stop();
    if (captura) captura->Release();
    if (cliente) cliente->Release();
    if (evento) CloseHandle(evento);
  }

  HRESULT abrir(DWORD pid, const char** onde) {
    AUDIOCLIENT_ACTIVATION_PARAMS params = {};
    params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    params.ProcessLoopbackParams.TargetProcessId = pid;
    params.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
    PROPVARIANT prop = {};
    prop.vt = VT_BLOB;
    prop.blob.cbSize = sizeof(params);
    prop.blob.pBlobData = reinterpret_cast<BYTE*>(&params);

    Ativacao* ativacao = new Ativacao();
    IActivateAudioInterfaceAsyncOperation* op = nullptr;
    *onde = "ActivateAudioInterfaceAsync";
    HRESULT hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient), &prop, ativacao, &op);
    if (SUCCEEDED(hr)) {
      WaitForSingleObject(ativacao->pronto, INFINITE);
      *onde = "ativacao do audio do processo";
      hr = ativacao->resultado;
      cliente = ativacao->cliente;
    }
    if (op) op->Release();
    ativacao->Release();
    if (FAILED(hr)) return hr;

    WAVEFORMATEX formato = formatoPcm();
    *onde = "IAudioClient::Initialize";
    hr = cliente->Initialize(AUDCLNT_SHAREMODE_SHARED,
                             AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK |
                                 AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                             200000 /* 20 ms */, 0, &formato, nullptr);
    if (FAILED(hr)) return hr;
    evento = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    *onde = "SetEventHandle";
    if (FAILED(hr = cliente->SetEventHandle(evento))) return hr;
    *onde = "GetService";
    if (FAILED(hr = cliente->GetService(IID_PPV_ARGS(&captura)))) return hr;
    *onde = "Start";
    return cliente->Start();
  }
};

// ── Um aplicativo só ─────────────────────────────────────────────────────────
static int capturarUm(DWORD pid) {
  Captura c;
  const char* onde = "";
  HRESULT hr = c.abrir(pid, &onde);
  if (FAILED(hr)) falhar(onde, hr);
  fprintf(stderr, "ok\n");
  fflush(stderr);

  HANDLE saida = GetStdHandle(STD_OUTPUT_HANDLE);
  std::vector<BYTE> silencio;
  for (;;) {
    WaitForSingleObject(c.evento, 200);
    UINT32 pacote = 0;
    while (SUCCEEDED(c.captura->GetNextPacketSize(&pacote)) && pacote > 0) {
      BYTE* dados = nullptr;
      UINT32 quadros = 0;
      DWORD flags = 0;
      hr = c.captura->GetBuffer(&dados, &quadros, &flags, nullptr, nullptr);
      if (FAILED(hr)) falhar("GetBuffer", hr);
      DWORD bytes = quadros * 4;
      if ((flags & AUDCLNT_BUFFERFLAGS_SILENT) && silencio.size() < bytes) silencio.resize(bytes, 0);
      bool ok = escrever(saida, flags & AUDCLNT_BUFFERFLAGS_SILENT ? silencio.data() : dados, bytes);
      c.captura->ReleaseBuffer(quadros);
      if (!ok) return 0;  // o Resenha fechou a captura
    }
  }
}

// ── Vários aplicativos ───────────────────────────────────────────────────────
static std::wstring minusculas(std::wstring s) {
  for (wchar_t& c : s) c = static_cast<wchar_t>(towlower(c));
  return s;
}

static std::wstring caminhoDe(DWORD pid) {
  HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!p) return L"";
  wchar_t nome[32768];
  DWORD n = 32768;
  bool ok = QueryFullProcessImageNameW(p, 0, nome, &n) != 0;
  CloseHandle(p);
  return ok ? std::wstring(nome, n) : L"";
}

// Processos que têm som aberto em qualquer saída de áudio.
static std::set<DWORD> processosComSom() {
  std::set<DWORD> pids;
  IMMDeviceEnumerator* enumerador = nullptr;
  if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(&enumerador)))) return pids;
  IMMDeviceCollection* saidas = nullptr;
  UINT total = 0;
  if (SUCCEEDED(enumerador->EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE, &saidas))) saidas->GetCount(&total);
  for (UINT i = 0; i < total; i++) {
    IMMDevice* saida = nullptr;
    IAudioSessionManager2* gerente = nullptr;
    IAudioSessionEnumerator* sessoes = nullptr;
    int n = 0;
    if (SUCCEEDED(saidas->Item(i, &saida)) &&
        SUCCEEDED(saida->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&gerente))) &&
        SUCCEEDED(gerente->GetSessionEnumerator(&sessoes)))
      sessoes->GetCount(&n);
    for (int k = 0; k < n; k++) {
      IAudioSessionControl* controle = nullptr;
      IAudioSessionControl2* controle2 = nullptr;
      AudioSessionState estado = AudioSessionStateExpired;
      DWORD pid = 0;
      if (SUCCEEDED(sessoes->GetSession(k, &controle)) && SUCCEEDED(controle->GetState(&estado)) &&
          estado != AudioSessionStateExpired && SUCCEEDED(controle->QueryInterface(IID_PPV_ARGS(&controle2))) &&
          SUCCEEDED(controle2->GetProcessId(&pid)) && pid != 0)
        pids.insert(pid);
      if (controle2) controle2->Release();
      if (controle) controle->Release();
    }
    if (sessoes) sessoes->Release();
    if (gerente) gerente->Release();
    if (saida) saida->Release();
  }
  if (saidas) saidas->Release();
  enumerador->Release();
  return pids;
}

static std::string utf8(const std::wstring& s) {
  int n = WideCharToMultiByte(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
  std::string r(n, 0);
  WideCharToMultiByte(CP_UTF8, 0, s.c_str(), static_cast<int>(s.size()), &r[0], n, nullptr, nullptr);
  return r;
}

// Nome amigável gravado no .exe ("Google Chrome"), se houver.
static std::wstring descricaoDe(const std::wstring& caminho) {
  DWORD lixo = 0;
  DWORD n = GetFileVersionInfoSizeW(caminho.c_str(), &lixo);
  if (!n) return L"";
  std::vector<BYTE> info(n);
  struct { WORD lingua, pagina; } *linguas = nullptr;
  UINT tam = 0;
  if (!GetFileVersionInfoW(caminho.c_str(), 0, n, info.data()) ||
      !VerQueryValueW(info.data(), L"\\VarFileInfo\\Translation", reinterpret_cast<void**>(&linguas), &tam) || tam < sizeof(*linguas))
    return L"";
  wchar_t chave[64];
  swprintf_s(chave, L"\\StringFileInfo\\%04x%04x\\FileDescription", linguas->lingua, linguas->pagina);
  wchar_t* texto = nullptr;
  if (!VerQueryValueW(info.data(), chave, reinterpret_cast<void**>(&texto), &tam) || !tam) return L"";
  std::wstring r(texto);
  for (wchar_t& c : r) if (c < 32) c = L' ';
  return r;
}

static int listar() {
  std::set<std::wstring> vistos;
  for (DWORD pid : processosComSom()) {
    std::wstring caminho = caminhoDe(pid);
    if (caminho.empty() || !vistos.insert(minusculas(caminho)).second) continue;
    printf("%s\t%s\n", utf8(caminho).c_str(), utf8(descricaoDe(caminho)).c_str());
  }
  fflush(stdout);
  return 0;
}

struct Processo { DWORD pai; std::wstring exe; };

static std::map<DWORD, Processo> processos() {
  std::map<DWORD, Processo> r;
  HANDLE foto = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (foto == INVALID_HANDLE_VALUE) return r;
  PROCESSENTRY32W e = {};
  e.dwSize = sizeof(e);
  for (BOOL ok = Process32FirstW(foto, &e); ok; ok = Process32NextW(foto, &e))
    r[e.th32ProcessID] = {e.th32ParentProcessID, minusculas(e.szExeFile)};
  CloseHandle(foto);
  return r;
}

static bool descendeDe(const std::map<DWORD, Processo>& todos, DWORD pid, DWORD ancestral) {
  for (int i = 0; i < 64; i++) {
    auto p = todos.find(pid);
    if (p == todos.end() || p->second.pai == pid || p->second.pai == 0) return false;
    pid = p->second.pai;
    if (pid == ancestral) return true;
  }
  return false;
}

// Quem capturar agora. A captura inclui os filhos do processo, então ficam de fora: os
// excluídos, quem tem um excluído entre os filhos e quem já vem junto com o pai.
static std::set<DWORD> escolher(const std::set<std::wstring>& fora) {
  std::map<DWORD, Processo> todos = processos();
  std::vector<DWORD> bons;
  for (DWORD pid : processosComSom()) {
    auto p = todos.find(pid);
    if (p == todos.end() || fora.count(p->second.exe)) continue;
    bool vaza = false;
    for (const auto& outro : todos)
      if (fora.count(outro.second.exe) && descendeDe(todos, outro.first, pid)) { vaza = true; break; }
    if (!vaza) bons.push_back(pid);
  }
  std::set<DWORD> r;
  for (DWORD pid : bons)
    if (std::none_of(bons.begin(), bons.end(), [&](DWORD o) { return o != pid && descendeDe(todos, pid, o); })) r.insert(pid);
  return r;
}

constexpr size_t BLOCO = 480 * 2;       // 10 ms estéreo
constexpr size_t FOLGA = BLOCO * 3;     // acumula 30 ms antes de tocar
constexpr size_t FILA_MAX = BLOCO * 12;  // acima de 120 ms, descarta o atraso

struct Fonte {
  Captura c;
  std::deque<int16_t> fila;
  bool tocando = false;

  bool ler() {
    UINT32 pacote = 0;
    HRESULT hr;
    while (SUCCEEDED(hr = c.captura->GetNextPacketSize(&pacote)) && pacote > 0) {
      BYTE* dados = nullptr;
      UINT32 quadros = 0;
      DWORD flags = 0;
      if (FAILED(hr = c.captura->GetBuffer(&dados, &quadros, &flags, nullptr, nullptr))) return false;
      const int16_t* pcm = reinterpret_cast<const int16_t*>(dados);
      if (flags & AUDCLNT_BUFFERFLAGS_SILENT) fila.insert(fila.end(), quadros * 2, 0);
      else fila.insert(fila.end(), pcm, pcm + quadros * 2);
      c.captura->ReleaseBuffer(quadros);
    }
    if (fila.size() > FILA_MAX) fila.erase(fila.begin(), fila.end() - FOLGA);
    return SUCCEEDED(hr);
  }

  void somar(int32_t* mistura) {
    if (!tocando && fila.size() >= FOLGA) tocando = true;
    if (fila.size() < BLOCO) tocando = false;
    if (!tocando) return;
    for (size_t i = 0; i < BLOCO; i++) mistura[i] += fila[i];
    fila.erase(fila.begin(), fila.begin() + BLOCO);
  }
};

static int capturarVarios(const std::set<std::wstring>& fora) {
  timeBeginPeriod(1);
  std::map<DWORD, std::unique_ptr<Fonte>> fontes;
  HANDLE saida = GetStdHandle(STD_OUTPUT_HANDLE);
  LARGE_INTEGER freq, inicio, agora;
  QueryPerformanceFrequency(&freq);
  QueryPerformanceCounter(&inicio);
  fprintf(stderr, "ok\n");
  fflush(stderr);

  for (long long bloco = 0;; bloco++) {
    if (bloco % 200 == 0) {  // a cada 2 s: apps que abriram ou fecharam
      std::set<DWORD> quero = escolher(fora);
      for (auto f = fontes.begin(); f != fontes.end();) f = quero.count(f->first) ? std::next(f) : fontes.erase(f);
      for (DWORD pid : quero) {
        if (fontes.count(pid)) continue;
        auto nova = std::make_unique<Fonte>();
        const char* onde = "";
        if (SUCCEEDED(nova->c.abrir(pid, &onde))) fontes[pid] = std::move(nova);
      }
    }
    int32_t mistura[BLOCO] = {};
    for (auto f = fontes.begin(); f != fontes.end();) {
      if (!f->second->ler()) { f = fontes.erase(f); continue; }
      f->second->somar(mistura);
      ++f;
    }
    int16_t pcm[BLOCO];
    for (size_t i = 0; i < BLOCO; i++) pcm[i] = static_cast<int16_t>(std::max(-32768, std::min(32767, mistura[i])));
    if (!escrever(saida, pcm, sizeof(pcm))) return 0;  // o Resenha fechou a captura

    QueryPerformanceCounter(&agora);
    long long ms = (agora.QuadPart - inicio.QuadPart) * 1000 / freq.QuadPart;
    long long falta = (bloco + 1) * 10 - ms;
    if (falta > 0) Sleep(static_cast<DWORD>(falta));
    else if (falta < -500) { inicio = agora; bloco = -1; }  // o PC dormiu: recomeça a contagem
  }
}

// Apertar para falar: escreve "1" quando a tecla desce e "0" quando sobe. Só lê o estado dessa
// tecla, sem interceptar nada. Termina quando quem o abriu fecha o stdin.
static int vigiarTecla(int vk) {
  HANDLE entrada = GetStdHandle(STD_INPUT_HANDLE);
  bool antes = false;
  for (unsigned volta = 0;; volta++) {
    const bool agora = (GetAsyncKeyState(vk) & 0x8000) != 0;
    if (volta == 0 || agora != antes) {
      puts(agora ? "1" : "0");
      if (fflush(stdout) != 0) return 0;
      antes = agora;
    }
    if (volta % 64 == 0 && !PeekNamedPipe(entrada, nullptr, 0, nullptr, nullptr, nullptr)) return 0;
    Sleep(8);
  }
}

int wmain(int argc, wchar_t** argv) {
  DWORD pid = 0;
  bool lista = false;
  std::set<std::wstring> fora;
  for (int i = 1; i < argc; i++) {
    if (wcscmp(argv[i], L"--lista") == 0) lista = true;
    if (i + 1 >= argc) break;
    if (wcscmp(argv[i], L"--fora") == 0) fora.insert(minusculas(argv[i + 1]));
    if (wcscmp(argv[i], L"--tecla") == 0) {
      const int vk = _wtoi(argv[i + 1]);
      return vk > 2 && vk < 255 ? vigiarTecla(vk) : 1;
    }
    if (wcscmp(argv[i], L"--pid") == 0) pid = wcstoul(argv[i + 1], nullptr, 10);
    if (wcscmp(argv[i], L"--hwnd") == 0) {
      HWND janela = reinterpret_cast<HWND>(static_cast<INT_PTR>(_wcstoui64(argv[i + 1], nullptr, 10)));
      GetWindowThreadProcessId(janela, &pid);
    }
  }
  HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  if (FAILED(hr)) falhar("CoInitializeEx", hr);
  if (lista) return listar();
  if (!fora.empty()) return capturarVarios(fora);
  if (pid == 0) falhar("janela ou processo nao encontrado", E_INVALIDARG);
  return capturarUm(pid);
}
