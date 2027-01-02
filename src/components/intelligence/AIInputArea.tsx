import React, { useRef, useEffect, useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Mic, MicOff, Send, ArrowUp, Loader2, CheckCircle, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { startRecognition, stopSpeaking, voiceInputSupported, type VoiceRecognitionHandle } from '@/utils/voice'

interface AIInputAreaProps {
  onSend: (text: string) => void
  disabled?: boolean
  status?: 'idle' | 'thinking' | 'executing' | 'result' | 'error'
  progress?: number
  suggestions?: string[]
  placeholder?: string
  /** Auto-send the final recognized phrase (hands-free voice control). */
  voiceAutoSend?: boolean
  /**
   * Increment to programmatically start listening (e.g. after TTS finishes
   * in hands-free voice conversation mode).
   */
  voiceResumeToken?: number
}

export function AIInputArea({
  onSend,
  disabled = false,
  status = 'idle',
  progress = 0,
  placeholder,
  voiceAutoSend = true,
  voiceResumeToken = 0,
}: AIInputAreaProps) {
  const { t } = useTranslation();
  const prefersReducedMotion = useReducedMotion()
  const resolvedPlaceholder = placeholder || t('ai.help_question');
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const [listening, setListening] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const recognitionRef = useRef<VoiceRecognitionHandle | null>(null)
  const lastResumeToken = useRef(0)
  const [height, setHeight] = useState(52)
  const voiceSupported = voiceInputSupported()

  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value
    setText(value)
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      const newHeight = Math.min(textareaRef.current.scrollHeight, 180)
      setHeight(newHeight)
    }
  }, [])

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (text.trim() && !disabled) {
        onSend(text.trim())
        setText('')
        setHeight(52)
      }
    }
  }, [text, disabled, onSend])

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      const newHeight = Math.min(textareaRef.current.scrollHeight, 180)
      setHeight(newHeight)
    }
  }, [text])

  const isProcessing = status !== 'idle'

  const startListening = useCallback(() => {
    if (disabled) return
    setVoiceError(null)
    stopSpeaking()
    const handle = startRecognition({
      onInterim: (transcript) => setText(transcript),
      onFinal: (transcript) => {
        if (voiceAutoSend && transcript && !disabled) {
          onSend(transcript)
          setText('')
          setHeight(52)
        } else {
          setText(transcript)
        }
      },
      onEnd: () => setListening(false),
      onError: (message) => {
        setVoiceError(message)
        setListening(false)
        setTimeout(() => setVoiceError(null), 4000)
      },
    })
    if (handle) {
      recognitionRef.current = handle
      setListening(true)
    }
  }, [voiceAutoSend, disabled, onSend])

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop()
    setListening(false)
  }, [])

  useEffect(() => {
    if (!voiceResumeToken || voiceResumeToken === lastResumeToken.current) return
    lastResumeToken.current = voiceResumeToken
    if (!disabled && voiceSupported && !listening) startListening()
  }, [voiceResumeToken, disabled, voiceSupported, listening, startListening])

  useEffect(() => () => {
    recognitionRef.current?.stop()
    stopSpeaking()
  }, [])

  return (
    <div className="px-3 sm:px-4 md:px-6 pt-2 dv-composer-pad">
      <AnimatePresence mode="wait">
        {isProcessing ? (
          <motion.div
            key="status"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center gap-3 px-5 py-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.06] backdrop-blur-xl"
          >
            {status === 'thinking' && (
              <>
                <div className="relative">
                  <motion.div
                    animate={prefersReducedMotion ? undefined : { rotate: 360 }}
                    transition={prefersReducedMotion ? undefined : { duration: 2, repeat: Infinity, ease: 'linear' }}
                    className="w-5 h-5 rounded-full border-2 border-dv-gold/20 border-t-dv-gold"
                  />
                </div>
                <span className="text-sm text-txt-secondary font-medium">{t('ai.analyzing')}</span>
                <motion.div
                  className="flex gap-1 ml-auto"
                  initial={prefersReducedMotion ? false : 'hidden'}
                  animate={prefersReducedMotion ? undefined : 'visible'}
                  variants={prefersReducedMotion ? undefined : { visible: { transition: { staggerChildren: 0.15 } } }}
                >
                  {[0, 1, 2].map((i) => (
                    <motion.div
                      key={i}
                      variants={prefersReducedMotion ? undefined : {
                        hidden: { opacity: 0.2, scale: 0.8 },
                        visible: { opacity: [0.2, 0.8, 0.2], scale: [0.8, 1, 0.8], transition: { duration: 1.2, repeat: Infinity } },
                      }}
                      className="w-1.5 h-1.5 rounded-full bg-dv-gold/60"
                    />
                  ))}
                </motion.div>
              </>
            )}
            {status === 'executing' && (
              <>
                <motion.div
                  animate={prefersReducedMotion ? undefined : { rotate: 360 }}
                  transition={prefersReducedMotion ? undefined : { duration: 3, repeat: Infinity, ease: 'linear' }}
                  className="w-5 h-5 rounded-full border-2 border-dv-gold/20 border-t-dv-gold border-r-transparent"
                />
                <span className="text-sm text-txt-secondary font-medium">{t('ai.executing')}</span>
                <div className="flex-1 h-1.5 bg-white/[0.05] rounded-full overflow-hidden max-w-[200px]">
                  <motion.div
                    initial={prefersReducedMotion ? false : { width: 0 }}
                    animate={{ width: `${progress}%` }}
                    transition={{ duration: prefersReducedMotion ? 0 : 0.32, ease: 'easeOut' }}
                    className="h-full bg-gradient-to-r from-dv-gold to-dv-gold/60 rounded-full"
                  />
                </div>
                <span className="text-[11px] text-txt-muted tabular-nums">{Math.round(progress)}%</span>
              </>
            )}
            {status === 'result' && (
              <>
                <motion.div
                  initial={prefersReducedMotion ? false : { scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
                >
                  <CheckCircle size={18} className="text-green-400" />
                </motion.div>
                <span className="text-sm text-green-400 font-medium">{t('ai.ready')}</span>
              </>
            )}
            {status === 'error' && (
              <>
                <motion.div
                  initial={prefersReducedMotion ? false : { scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
                >
                  <X size={18} className="text-red-400" />
                </motion.div>
                <span className="text-sm text-red-400 font-medium">{t('ai.error_status')}</span>
              </>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="input"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              'relative rounded-[1.35rem] transition-shadow duration-200',
              focused
                ? 'shadow-[0_0_40px_rgba(201,169,110,0.12)] ring-1 ring-dv-gold/30'
                : 'shadow-[0_8px_32px_rgba(0,0,0,0.25)] ring-1 ring-white/[0.08]'
            )}
          >
            <div className="relative bg-white/[0.03] backdrop-blur-xl rounded-2xl border border-white/[0.06] overflow-hidden">
              <textarea
                ref={textareaRef}
                value={text}
                onChange={handleChange}
                onKeyDown={handleKeyDown}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                disabled={disabled}
                placeholder={resolvedPlaceholder}
                className={cn(
                  'w-full bg-transparent px-5 py-3.5 pr-14 text-[13px] text-txt-primary',
                  'placeholder:text-txt-muted/50 resize-none outline-none',
                  'transition-colors duration-200',
                  'disabled:cursor-not-allowed disabled:opacity-50'
                )}
                style={{ height }}
                rows={1}
              />

              <div className="absolute right-3 bottom-2.5 flex items-center gap-1.5">
                <motion.button
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.04 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                  onClick={() => (listening ? stopListening() : startListening())}
                  disabled={disabled || !voiceSupported}
                  title={voiceSupported ? (listening ? t('ai.stop_recording') : t('ai.voice_input')) : t('ai.voice_not_supported')}
                  aria-label={listening ? 'Остановить голосовой ввод' : 'Начать голосовой ввод'}
                  className={cn(
                    'relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors',
                    listening
                      ? 'text-red-400 bg-red-400/10'
                      : voiceSupported
                        ? 'text-txt-muted hover:text-txt-secondary hover:bg-white/[0.05]'
                        : 'text-txt-ghost/30 cursor-not-allowed'
                  )}
                >
                  {listening && (
                    prefersReducedMotion ? (
                      <span className="absolute inset-0 rounded-xl bg-red-400/15" />
                    ) : (
                      <motion.span
                        className="absolute inset-0 rounded-xl bg-red-400/20"
                        animate={{ scale: [1, 1.35, 1], opacity: [0.6, 0, 0.6] }}
                        transition={{ duration: 1.5, repeat: Infinity }}
                      />
                    )
                  )}
                  {voiceSupported ? <Mic size={16} /> : <MicOff size={16} />}
                </motion.button>
                <motion.button
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.04 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                  onClick={() => { if (text.trim() && !disabled) { onSend(text.trim()); setText(''); setHeight(52) } }}
                  disabled={disabled || !text.trim()}
                  aria-label="Отправить сообщение"
                  title="Отправить сообщение"
                  className={cn(
                    'flex h-11 w-11 items-center justify-center rounded-xl transition-colors',
                    text.trim()
                      ? 'bg-dv-gold text-dv-gold-on shadow-lg shadow-dv-gold/20'
                      : 'bg-white/[0.05] text-txt-muted'
                  )}
                >
                  <ArrowUp size={16} strokeWidth={2.5} />
                </motion.button>
              </div>
            </div>

            <p className="dv-composer-hint min-h-4 text-center text-[11px] leading-4 mt-1.5 select-none" role="status" aria-live="polite">
              {voiceError ? (
                <span className="text-error">{voiceError}</span>
              ) : listening ? (
                <span className="text-dv-gold">{t('ai.listening_hint')}</span>
              ) : (
                <span className="text-txt-muted">
                  {t('ai.footer_hint')}
                  {voiceSupported ? t('ai.mic_hint') : ''}
                </span>
              )}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
