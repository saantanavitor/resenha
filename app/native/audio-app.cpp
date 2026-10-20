// audio-app.exe: captura o som de UM aplicativo (e dos processos filhos dele) usando
// o Process Loopback do Windows (Windows 10 2004 / build 19041 ou mais novo).
//
// Uso:   audio-app.exe --hwnd <janela>     ou     audio-app.exe --pid <processo>
// Saída: PCM 16-bit, estéreo, 48 kHz, intercalado, em stdout (binário).
//        Em stderr escreve "ok" quando a captura começa, ou "erro: ..." e sai.
// Termina sozinho quando quem o abriu fecha o pipe de stdout.
//
// Compilar (Prompt de Desenvolvedor x64):  cl /O2 /EHsc /W3 audio-app.cpp

#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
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
#include <vector>

#pragma comment(lib, "mmdevapi.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "user32.lib")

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

int wmain(int argc, wchar_t** argv) {
  DWORD pid = 0;
  for (int i = 1; i + 1 < argc; i++) {
    if (wcscmp(argv[i], L"--pid") == 0) pid = wcstoul(argv[i + 1], nullptr, 10);
    if (wcscmp(argv[i], L"--hwnd") == 0) {
      HWND janela = reinterpret_cast<HWND>(static_cast<INT_PTR>(_wcstoui64(argv[i + 1], nullptr, 10)));
      GetWindowThreadProcessId(janela, &pid);
    }
  }
  if (pid == 0) falhar("janela ou processo nao encontrado", E_INVALIDARG);

  HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  if (FAILED(hr)) falhar("CoInitializeEx", hr);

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
  hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient), &prop, ativacao, &op);
  if (FAILED(hr)) falhar("ActivateAudioInterfaceAsync", hr);
  WaitForSingleObject(ativacao->pronto, INFINITE);
  if (FAILED(ativacao->resultado)) falhar("ativacao do audio do processo", ativacao->resultado);
  IAudioClient* cliente = ativacao->cliente;

  WAVEFORMATEX formato = {};
  formato.wFormatTag = WAVE_FORMAT_PCM;
  formato.nChannels = 2;
  formato.nSamplesPerSec = 48000;
  formato.wBitsPerSample = 16;
  formato.nBlockAlign = formato.nChannels * formato.wBitsPerSample / 8;
  formato.nAvgBytesPerSec = formato.nSamplesPerSec * formato.nBlockAlign;

  hr = cliente->Initialize(AUDCLNT_SHAREMODE_SHARED,
                           AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK |
                               AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                           200000 /* 20 ms */, 0, &formato, nullptr);
  if (FAILED(hr)) falhar("IAudioClient::Initialize", hr);

  HANDLE evento = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  hr = cliente->SetEventHandle(evento);
  if (FAILED(hr)) falhar("SetEventHandle", hr);

  IAudioCaptureClient* captura = nullptr;
  hr = cliente->GetService(IID_PPV_ARGS(&captura));
  if (FAILED(hr)) falhar("GetService", hr);

  hr = cliente->Start();
  if (FAILED(hr)) falhar("Start", hr);

  fprintf(stderr, "ok\n");
  fflush(stderr);

  HANDLE saida = GetStdHandle(STD_OUTPUT_HANDLE);
  std::vector<BYTE> silencio;

  for (;;) {
    WaitForSingleObject(evento, 200);
    UINT32 pacote = 0;
    while (SUCCEEDED(captura->GetNextPacketSize(&pacote)) && pacote > 0) {
      BYTE* dados = nullptr;
      UINT32 quadros = 0;
      DWORD flags = 0;
      hr = captura->GetBuffer(&dados, &quadros, &flags, nullptr, nullptr);
      if (FAILED(hr)) falhar("GetBuffer", hr);
      DWORD bytes = quadros * formato.nBlockAlign;
      bool ok;
      if (flags & AUDCLNT_BUFFERFLAGS_SILENT) {
        if (silencio.size() < bytes) silencio.resize(bytes, 0);
        ok = escrever(saida, silencio.data(), bytes);
      } else {
        ok = escrever(saida, dados, bytes);
      }
      captura->ReleaseBuffer(quadros);
      if (!ok) {  // o Resenha fechou a captura
        cliente->Stop();
        return 0;
      }
    }
  }
}
