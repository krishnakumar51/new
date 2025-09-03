import React, { useState, useRef, useEffect } from 'react';
import { ShoppingCart, User } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { useParams, useLocation } from 'react-router-dom';
import { ToastContainer, toast } from 'react-toastify';
import { ScrollArea } from '@/components/ui/scroll-area';
import FloatingInput from './FloatingInput';

interface Message {
    id: string;
    content: string;
    role: 'user' | 'ai';
    timestamp: Date;
    meta?: {
        processing_time_ms?: number;
        model_used?: string;
        session_id?: string;
    };
}

interface SessionStatus {
    session_id: string;
    status: 'queued' | 'processing' | 'completed' | 'failed';
    chats: Array<{role: string; content: string}>;
    meta?: any;
}

const ChatSessoinInterface = () => {
    const [messages, setMessages] = useState<Message[]>([]);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const [isTyping, setIsTyping] = useState(false);
    const [sessionStatus, setSessionStatus] = useState<string>('idle');
    const [isProcessing, setIsProcessing] = useState(false);

    const { id } = useParams();
    const location = useLocation();

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    async function get_user_session() {
        try {
            // Try new session-status endpoint first
            const statusRes = await fetch(`http://localhost:8000/api/users/session-status/${id}`, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
            });

            if (statusRes.ok) {
                const statusData: SessionStatus = await statusRes.json();
                
                // Convert chats to Message format with metadata
                const convertedMessages: Message[] = statusData.chats.map((chat, index) => ({
                    id: `${index}`,
                    content: chat.content,
                    role: chat.role as 'user' | 'ai',
                    timestamp: new Date(),
                    meta: chat.role === 'assistant' ? statusData.meta : undefined
                }));
                
                setMessages(convertedMessages);
                setSessionStatus(statusData.status);
                return;
            }

            // Fallback to legacy endpoint
            const res = await fetch(`http://localhost:8000/api/users/get-session/${id}`, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
            });

            if (!res.ok) throw new Error('Failed to fetch session');
            const resData = await res.json();
            setMessages(resData.chats || []);
        } catch (e) {
            console.error(e);
            toast.error('Failed to load session');
        }
    }

    async function create_new_session(message: string) {
        try {
            await fetch('http://localhost:8000/api/users/create-session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: message, session_id: id }),
                credentials: 'include',
            });
        } catch (e) {
            console.error(e);
            toast.error('Failed to create session');
        }
    }

    async function update_chat_session(message: string, userMessage: Message) {
        try {
            // optimistically add message
            setMessages((prev) => [...prev, userMessage]);

            const res = await fetch(`http://localhost:8000/api/users/update-session/${id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ role: 'user', content: message }),
                credentials: 'include',
            });

            if (!res.ok) {
                throw new Error('Failed to update session');
            }
        } catch (e) {
            console.error('Failed to send query.', e);
            toast.error('Failed to send query to agent', { theme: 'colored' });
            // rollback optimistic update
            setMessages((prev) => prev.slice(0, prev.length - 1));
        }
    }

    // New async processing function
    async function sendMessageAsync(message: string, userMessage: Message) {
        try {
            setMessages((prev) => [...prev, userMessage]);
            setIsProcessing(true);
            setIsTyping(true);

            // Use the new async endpoint
            const res = await fetch('http://localhost:8000/api/users/process-chat-async', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message }),
                credentials: 'include',
            });

            if (!res.ok) throw new Error('Failed to send message');
            
            const response = await res.json();
            const sessionId = response.session_id;
            
            // Clear the new session flag after first message
            sessionStorage.removeItem('is_new_session');
            
            // Start polling for status
            pollSessionStatus(sessionId);
            
        } catch (e) {
            console.error('Failed to send message:', e);
            toast.error('Failed to send message');
            setMessages((prev) => prev.slice(0, prev.length - 1));
            setIsProcessing(false);
            setIsTyping(false);
        }
    }

    // Add polling function for session status
    async function pollSessionStatus(sessionId: string) {
        const maxAttempts = 60; // 5 minutes max
        let attempts = 0;

        const poll = async () => {
            try {
                const res = await fetch(`http://localhost:8000/api/users/session-status/${sessionId}`, {
                    method: 'GET',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                });

                if (!res.ok) throw new Error('Failed to get session status');
                
                const statusData: SessionStatus = await res.json();
                setSessionStatus(statusData.status);

                if (statusData.status === 'completed') {
                    // Update messages with AI response and metadata
                    const lastChat = statusData.chats[statusData.chats.length - 1];
                    if (lastChat && lastChat.role === 'assistant') {
                        const aiMessage: Message = {
                            id: Date.now().toString(),
                            content: lastChat.content,
                            role: 'ai',
                            timestamp: new Date(),
                            meta: statusData.meta
                        };
                        
                        setMessages((prev) => [...prev, aiMessage]);
                    }
                    setIsProcessing(false);
                    setIsTyping(false);
                    return;
                } else if (statusData.status === 'failed') {
                    toast.error('AI processing failed');
                    setIsProcessing(false);
                    setIsTyping(false);
                    return;
                }

                // Continue polling if still processing
                attempts++;
                if (attempts < maxAttempts) {
                    setTimeout(poll, 5000); // Poll every 5 seconds
                } else {
                    toast.error('Processing timeout');
                    setIsProcessing(false);
                    setIsTyping(false);
                }
            } catch (e) {
                console.error('Polling error:', e);
                setIsProcessing(false);
                setIsTyping(false);
            }
        };

        poll();
    }

    useEffect(() => {
        const get_session_status = sessionStorage.getItem('is_new_session');
        if (get_session_status === 'true') {
            const message = sessionStorage.getItem('message');
            // handle redirect message if present
            handleRedirectSendMessage(message);
            if (message) create_new_session(message);
            sessionStorage.removeItem('message');
            sessionStorage.removeItem('is_new_session');
        } else {
            get_user_session();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location]);

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleRedirectSendMessage = (message: string | null) => {
        if (!message) return;
        const trimmed = message.trim();
        if (!trimmed) return;

        const userMessage: Message = {
            id: Date.now().toString(),
            content: trimmed,
            role: 'user',
            timestamp: new Date(),
        };

        setMessages((prev) => [...prev, userMessage]);

        // simulate AI response
        setIsTyping(true);
        setTimeout(() => {
            const aiMessage: Message = {
                id: (Date.now() + 1).toString(),
                content: 'This is AI replying to your message',
                role: 'ai',
                timestamp: new Date(),
            };
            setMessages((prev) => [...prev, aiMessage]);
            setIsTyping(false);
        }, 1000);
    };

    // This handler matches FloatingInput's expected signature (message, files?)
    const handleSendMessage = async (message: string, files?: File[]) => {
        const trimmed = message?.trim();
        if (!trimmed || isProcessing) return;

        const userMessage: Message = {
            id: Date.now().toString(),
            content: trimmed,
            role: 'user',
            timestamp: new Date(),
        };

        // Check if this is a new session (from redirect)
        const isNewSession = sessionStorage.getItem('is_new_session') === 'true';
        
        if (isNewSession) {
            // Use new async processing for new sessions
            await sendMessageAsync(trimmed, userMessage);
        } else {
            // Use existing flow for existing sessions
            await update_chat_session(trimmed, userMessage);
        }
    };

    const formatTime = (date: Date) =>
        date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });

    return (
        <div className="flex flex-col h-screen bg-chat-background">
            <ToastContainer />

            {messages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-start px-4 pt-32">
                    <div className="text-center max-w-2xl mx-auto animate-fade-in">
                        <h1 className="text-5xl sm:text-6xl font-extrabold tracking-tight text-scraper-text-primary mb-6 bg-gradient-to-r from-scraper-text-primary to-scraper-accent-primary bg-clip-text text-transparent">
                            WebScraper AI
                        </h1>

                        <p className="text-scraper-text-secondary text-lg sm:text-xl mb-10 leading-relaxed font-medium">
                            Intelligent web data extraction & analysis
                        </p>
                    </div>

                    <div className="w-full max-w-3xl mx-auto mt-8">
                        <FloatingInput onSendMessage={handleSendMessage} disabled={isTyping} centered={true} />
                    </div>
                </div>
            ) : (
                <>
                    <ScrollArea className="flex-1 px-4 sm:px-6">
                        <div className="max-w-4xl mx-auto pt-8 pb-32">
                            <div className="space-y-6">
                                {messages.map((message, index) => (
                                    <div
                                        key={message.id}
                                        className={`flex items-start gap-3 animate-fade-in ${
                                            message.role === 'user' ? 'flex-row-reverse' : 'flex-row'
                                        }`}
                                        style={{ animationDelay: `${index * 50}ms` }}
                                    >
                                        <Avatar className={`w-10 h-10 ${message.role === 'ai' ? 'bg-chat-ai-bubble' : 'bg-gradient-user'}`}>
                                            <AvatarFallback
                                                className={`${message.role === 'ai' ? 'bg-chat-ai-bubble text-chat-ai-text' : 'bg-gradient-user text-chat-user-text'}`}>
                                                {message.role === 'ai' ? <ShoppingCart className="w-5 h-5" /> : <User className="w-5 h-5" />}
                                            </AvatarFallback>
                                        </Avatar>

                                        <div className={`flex flex-col max-w-[60%] ${message.role === 'user' ? 'items-end' : 'items-start'}`}>
                                            {message.role === 'ai' && (
                                                <div className="mb-2">
                                                    <h3 className="text-foreground font-medium text-xs">WebScraper AI</h3>
                                                </div>
                                            )}

                                            <div
                                                className={`px-3 py-2 rounded-2xl ${
                                                    message.role === 'user'
                                                        ? 'bg-gradient-user text-chat-user-text rounded-br-md shadow-glow'
                                                        : 'bg-transparent text-foreground'
                                                }`}
                                            >
                                                <p className="text-xs leading-normal">{message.content}</p>
                                            </div>
                                        </div>
                                    </div>
                                ))}

                                {(isTyping || isProcessing) && (
                                    <div className="animate-fade-in">
                                        <div className="flex items-start gap-3">
                                            <Avatar className="w-10 h-10 bg-chat-ai-bubble">
                                                <AvatarFallback className="bg-chat-ai-bubble text-chat-ai-text">
                                                    <ShoppingCart className="w-5 h-5" />
                                                </AvatarFallback>
                                            </Avatar>

                                            <div className="flex flex-col">
                                                <div className="mb-2">
                                                    <h3 className="text-foreground font-medium text-xs">WebScraper AI</h3>
                                                </div>

                                                <div className="bg-transparent text-foreground px-3 py-2 rounded-2xl">
                                                    <p className="text-xs mb-2">
                                                        {isProcessing ? `Processing your request... (${sessionStatus})` : 'Typing...'}
                                                    </p>
                                                    <div className="flex space-x-1">
                                                        <div className="w-2 h-2 bg-blue-500 rounded-full animate-bounce"></div>
                                                        <div className="w-2 h-2 bg-blue-500 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                                                        <div className="w-2 h-2 bg-blue-500 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div ref={messagesEndRef} />
                            </div>
                        </div>
                    </ScrollArea>

                    <div className="sticky bottom-0 bg-chat-background p-4">
                        <div className="max-w-4xl mx-auto">
                            <FloatingInput onSendMessage={handleSendMessage} disabled={isTyping} />
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

export default ChatSessoinInterface;
