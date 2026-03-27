import React, { useState, useEffect, useRef, useCallback } from 'react';

// Типы для станций
interface Station {
    name: string;
    url: string;
    genre: string;
}

// Список станций
const stations: Station[] = [
    { name: 'Rock, Alternative Rock, Metal', url: 'http://galnet.ru:8000/hard', genre: 'Rock' },
    { name: 'Ordinary Ambient', url: 'http://galnet.ru:8000/soft', genre: 'Ambient' },
    { name: 'Classical Music', url: 'http://stream.srg-ssr.ch/m/rsc_de/mp3_128', genre: 'Classical' },
    { name: 'Business FM', url: 'http://m1.bfm.ru:8000/fm64', genre: 'Business' },
    { name: 'Vesti FM', url: 'http://icecast.vgtrk.cdnvideo.ru/vestifm_mp3_128kbps', genre: 'News' },
    { name: 'Legends FM', url: 'http://live.legendy.by:8000/legendyfm', genre: 'Retro' },
    { name: 'Nashe Radio', url: 'http://nashe1.hostingradio.ru/nashe-128.mp3', genre: 'Rock' },
];

// Параметры эквалайзера: частота, тип фильтра, начальное усиление (dB)
const eqBands = [
    { freq: 60, type: 'lowshelf' as BiquadFilterType, label: '60 Hz' },
    { freq: 230, type: 'peaking' as BiquadFilterType, label: '230 Hz' },
    { freq: 910, type: 'peaking' as BiquadFilterType, label: '910 Hz' },
    { freq: 3600, type: 'peaking' as BiquadFilterType, label: '3.6 kHz' },
    { freq: 14000, type: 'highshelf' as BiquadFilterType, label: '14 kHz' },
];

const AudioPlayer: React.FC = () => {
    // Состояния
    const [currentStation, setCurrentStation] = useState<Station>(stations[0]);
    const [isPlaying, setIsPlaying] = useState(false);
    const [volume, setVolume] = useState(0.8);
    const [eqGains, setEqGains] = useState<number[]>(Array(eqBands.length).fill(0));
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    // Refs для Web Audio API и элементов DOM
    const audioElementRef = useRef<HTMLAudioElement | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
    const filterNodesRef = useRef<BiquadFilterNode[]>([]);
    const masterGainNodeRef = useRef<GainNode | null>(null);

    // Инициализация Web Audio графа (вызывается один раз при монтировании)
    const initAudioGraph = useCallback(async () => {
        if (!audioElementRef.current) return;

        // Создаём AudioContext (он изначально suspended)
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        audioContextRef.current = audioCtx;

        // Создаём источник из audio элемента
        const source = audioCtx.createMediaElementSource(audioElementRef.current);
        sourceNodeRef.current = source;

        // Создаём фильтры эквалайзера
        const filters: BiquadFilterNode[] = [];
        for (const band of eqBands) {
            const filter = audioCtx.createBiquadFilter();
            filter.type = band.type;
            filter.frequency.value = band.freq;
            filter.Q.value = 1; // стандартная добротность
            filter.gain.value = 0; // начальное усиление 0 dB
            filters.push(filter);
        }
        filterNodesRef.current = filters;

        // Создаём мастер-гейн для общей громкости
        const masterGain = audioCtx.createGain();
        masterGain.gain.value = volume;
        masterGainNodeRef.current = masterGain;

        // Соединяем: источник -> фильтры последовательно -> мастер-гейн -> назначение
        let prevNode: AudioNode = source;
        for (const filter of filters) {
            prevNode.connect(filter);
            prevNode = filter;
        }
        prevNode.connect(masterGain);
        masterGain.connect(audioCtx.destination);

        // Применяем текущие настройки эквалайзера
        updateEqualizer(eqGains);
    }, [volume, eqGains]); // Зависимости нужны для пересоздания графа при изменении? Но создаётся один раз.
    // На самом деле volume и eqGains изменяются динамически, но граф создаётся один раз.
    // Мы используем отдельный эффект для применения изменений.

    // Применение настроек эквалайзера
    const updateEqualizer = useCallback((gains: number[]) => {
        if (!filterNodesRef.current.length) return;
        filterNodesRef.current.forEach((filter, idx) => {
            filter.gain.value = gains[idx];
        });
    }, []);

    // Эффект для применения изменений громкости
    useEffect(() => {
        if (masterGainNodeRef.current) {
            masterGainNodeRef.current.gain.value = volume;
        }
    }, [volume]);

    // Эффект для применения изменений эквалайзера
    useEffect(() => {
        updateEqualizer(eqGains);
    }, [eqGains, updateEqualizer]);

    // Эффект инициализации Web Audio графа и очистки
    useEffect(() => {
        // Создаём audio элемент
        const audioEl = new Audio();
        audioEl.crossOrigin = 'anonymous'; // для возможности работы с Web Audio
        audioEl.preload = 'metadata';
        audioElementRef.current = audioEl;

        // Инициализируем граф
        initAudioGraph();

        // Обработчики событий audio элемента
        const handleCanPlay = () => {
            setLoading(false);
            setError(null);
        };
        const handleError = () => {
            setLoading(false);
            setError('Не удалось загрузить поток. Проверьте URL или подключение к интернету.');
            setIsPlaying(false);
        };
        const handleEnded = () => {
            setIsPlaying(false);
        };

        audioEl.addEventListener('canplay', handleCanPlay);
        audioEl.addEventListener('error', handleError);
        audioEl.addEventListener('ended', handleEnded);

        return () => {
            // Очистка
            audioEl.removeEventListener('canplay', handleCanPlay);
            audioEl.removeEventListener('error', handleError);
            audioEl.removeEventListener('ended', handleEnded);
            audioEl.pause();
            audioEl.src = '';
            if (audioContextRef.current) {
                audioContextRef.current.close();
            }
        };
    }, [initAudioGraph]);

    // Функция запуска/остановки воспроизведения
    const togglePlay = async () => {
        if (!audioElementRef.current || !audioContextRef.current) return;

        try {
            // Возобновляем AudioContext, если он приостановлен (необходимо для autoplay политик)
            if (audioContextRef.current.state === 'suspended') {
                await audioContextRef.current.resume();
            }

            if (isPlaying) {
                audioElementRef.current.pause();
                setIsPlaying(false);
            } else {
                setLoading(true);
                await audioElementRef.current.play();
                setIsPlaying(true);
            }
        } catch (err) {
            console.error('Playback error:', err);
            setError('Ошибка воспроизведения. Возможно, требуется взаимодействие с пользователем.');
            setIsPlaying(false);
        } finally {
            setLoading(false);
        }
    };

    // Смена станции
    const handleStationChange = (station: Station) => {
        if (!audioElementRef.current) return;

        setCurrentStation(station);
        setError(null);
        setLoading(true);

        // Меняем src и пытаемся воспроизвести, если был активный плеер
        audioElementRef.current.src = station.url;
        audioElementRef.current.load(); // перезагружаем

        if (isPlaying) {
            // Если плеер был включён, автоматически запускаем новую станцию
            audioElementRef.current.play()
                .then(() => {
                    setIsPlaying(true);
                    setLoading(false);
                })
                .catch((err) => {
                    console.error('Play error after station change:', err);
                    setError('Не удалось воспроизвести станцию. Проверьте поток.');
                    setIsPlaying(false);
                    setLoading(false);
                });
        } else {
            setLoading(false);
        }
    };

    // Обработчик изменения громкости
    const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = parseFloat(e.target.value);
        setVolume(val);
    };

    // Обработчик изменения эквалайзера
    const handleEqChange = (index: number, value: number) => {
        const newGains = [...eqGains];
        newGains[index] = value;
        setEqGains(newGains);
    };

    return (
        <div className="audio-player" style={{ padding: '20px', fontFamily: 'sans-serif', maxWidth: '800px', margin: '0 auto' }}>
            <h2>🎵 Аудиоплеер с эквалайзером</h2>

            {/* Список станций */}
            <div style={{ marginBottom: '20px' }}>
                <h3>Выберите станцию:</h3>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {stations.map((station) => (
                        <button
                            key={station.url}
                            onClick={() => handleStationChange(station)}
                            style={{
                                padding: '8px 12px',
                                background: currentStation.url === station.url ? '#007bff' : '#f0f0f0',
                                color: currentStation.url === station.url ? 'white' : 'black',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: 'pointer',
                            }}
                        >
                            {station.name}
                        </button>
                    ))}
                </div>
            </div>

            {/* Контролы воспроизведения и громкости */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '20px', marginBottom: '20px' }}>
                <button
                    onClick={togglePlay}
                    disabled={loading}
                    style={{
                        padding: '10px 20px',
                        fontSize: '16px',
                        background: isPlaying ? '#dc3545' : '#28a745',
                        color: 'white',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: loading ? 'not-allowed' : 'pointer',
                    }}
                >
                    {loading ? 'Загрузка...' : isPlaying ? '⏸ Пауза' : '▶ Воспроизвести'}
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>🔊 Громкость:</span>
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={volume}
                        onChange={handleVolumeChange}
                        style={{ width: '150px' }}
                    />
                    <span>{Math.round(volume * 100)}%</span>
                </div>
            </div>

            {/* Информация о текущей станции */}
            <div style={{ marginBottom: '20px', padding: '10px', background: '#e9ecef', borderRadius: '4px' }}>
                <strong>Сейчас играет:</strong> {currentStation.name} ({currentStation.genre})
            </div>

            {error && (
                <div style={{ color: 'red', marginBottom: '20px', padding: '10px', background: '#f8d7da', borderRadius: '4px' }}>
                    ❌ {error}
                </div>
            )}

            {/* Эквалайзер */}
            <div style={{ marginTop: '20px', borderTop: '1px solid #ccc', paddingTop: '20px' }}>
                <h3>🎛 Эквалайзер (5 полос)</h3>
                <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                    {eqBands.map((band, idx) => (
                        <div key={band.freq} style={{ textAlign: 'center', flex: 1, minWidth: '60px' }}>
                            <div>{band.label}</div>
                            <input
                                type="range"
                                min="-12"
                                max="12"
                                step="0.5"
                                value={eqGains[idx]}
                                onChange={(e) => handleEqChange(idx, parseFloat(e.target.value))}
                                style={{ writingMode: 'horizontal-tb', width: '100%' }}
                            />
                            <div style={{ fontSize: '12px' }}>{eqGains[idx]} dB</div>
                        </div>
                    ))}
                </div>
            </div>

            <div style={{ fontSize: '12px', marginTop: '20px', color: '#666' }}>
                ⚡ Примечание: эквалайзер работает через Web Audio API. Для корректной работы необходимо взаимодействие с плеером (нажать "Воспроизвести") после загрузки страницы.
            </div>
        </div>
    );
};

export default AudioPlayer;