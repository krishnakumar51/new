
import React, { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { X, Upload, Image as ImageIcon, Eye, Video, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';

interface ImageUploadProps {
  onImageSelect: (file: File) => void;
  onImageRemove: () => void;
  selectedImage: File | null;
  isCompact?: boolean;
  totalFiles?: File[];
}

const ImageUpload: React.FC<ImageUploadProps> = ({
  onImageSelect,
  onImageRemove,
  selectedImage,
  isCompact = false,
  totalFiles = []
}) => {
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    if (selectedImage) {
      const url = URL.createObjectURL(selectedImage);
      setPreviewUrl(url);
      setIsPreviewOpen(true);
      return () => URL.revokeObjectURL(url);
    } else {
      setPreviewUrl(null);
      setIsPreviewOpen(false);
    }
  }, [selectedImage]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (previewRef.current && !previewRef.current.contains(event.target as Node)) {
        setIsPreviewOpen(false);
      }
    };

    if (isPreviewOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isPreviewOpen]);

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Check file size (20MB limit)
    const maxFileSize = 20 * 1024 * 1024; // 20MB
    if (file.size > maxFileSize) {
      toast({
        title: "File too large",
        description: "This file exceeds the 20MB limit. Please choose a smaller file.",
        variant: "destructive"
      });
      return;
    }

    // Check total size (27MB limit)
    const currentTotalSize = totalFiles.reduce((sum, f) => sum + f.size, 0);
    const maxTotalSize = 27 * 1024 * 1024; // 27MB
    if (currentTotalSize + file.size > maxTotalSize) {
      toast({
        title: "Total size limit exceeded",
        description: "Total upload size cannot exceed 27MB. Please remove some files first.",
        variant: "destructive"
      });
      return;
    }

    // Accept images and videos
    if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
      onImageSelect(file);
    } else {
      toast({
        title: "Unsupported file type",
        description: "Please select an image or video file.",
        variant: "destructive"
      });
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleRemoveImage = () => {
    onImageRemove();
    setIsPreviewOpen(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <>
      {/* Upload Button */}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={handleUploadClick}
        className={cn(
          "text-scraper-text-muted hover:text-scraper-text-primary hover:bg-scraper-bg-hover/60 transition-all duration-200 rounded-full hover:scale-105",
          isCompact ? "h-6 w-6 p-0" : "h-8 w-8 p-0"
        )}
      >
        <ImageIcon className={cn(isCompact ? "w-3 h-3" : "w-4 h-4")} />
      </Button>

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Small Thumbnail Preview */}
      {selectedImage && previewUrl && (
        <div className="flex items-center gap-2 ml-2">
          <div className="relative group">
            <div className="w-8 h-8 rounded-lg overflow-hidden border border-scraper-border bg-scraper-bg-card flex items-center justify-center">
              {selectedImage.type.startsWith('image/') ? (
                <img
                  src={previewUrl}
                  alt="Selected file"
                  className="w-full h-full object-cover"
                />
              ) : selectedImage.type.startsWith('video/') ? (
                <Video className="w-4 h-4 text-scraper-text-muted" />
              ) : (
                <FileText className="w-4 h-4 text-scraper-text-muted" />
              )}
            </div>
            
            {/* Remove button */}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRemoveImage}
              className="absolute -top-1 -right-1 h-4 w-4 p-0 bg-red-500 hover:bg-red-600 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <X className="w-2 h-2" />
            </Button>
            
            {/* Eye icon for preview */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsPreviewOpen(true)}
              className="absolute inset-0 bg-black/50 text-white rounded-lg opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
            >
              <Eye className="w-3 h-3" />
            </Button>
          </div>
        </div>
      )}

      {/* Full Preview Modal */}
      {isPreviewOpen && previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="relative max-w-4xl max-h-[90vh] mx-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIsPreviewOpen(false)}
              className="absolute top-2 right-2 z-10 h-8 w-8 p-0 bg-black/50 hover:bg-black/70 text-white rounded-full"
            >
              <X className="w-4 h-4" />
            </Button>
            
            {selectedImage?.type.startsWith('image/') ? (
              <img
                src={previewUrl}
                alt="Preview"
                className="max-w-full max-h-full object-contain rounded-lg"
              />
            ) : selectedImage?.type.startsWith('video/') ? (
              <video
                src={previewUrl}
                controls
                className="max-w-full max-h-full rounded-lg"
              />
            ) : null}
          </div>
        </div>
      )}
    </>
  );
};

export default ImageUpload;
